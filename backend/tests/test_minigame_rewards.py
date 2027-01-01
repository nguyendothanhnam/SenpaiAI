from datetime import datetime, timedelta, timezone
import importlib.util
from pathlib import Path

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import FastAPI, Header
from fastapi.testclient import TestClient
from pydantic import ValidationError
from sqlalchemy import create_engine, event, inspect
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.api.minigame_rewards import router, StartRound, FinishRound
from app.core.auth import get_current_active_user
from app.core.database import Base, get_db
from app.models.database import (
    DailyTask, MinigameRewardRound, PetEquipment, PetEvent, PetInventory, PointTransaction, User, UserGameProfile, UserPet,
)
from app.services import minigame_rewards as rewards
from app.services import pet_service
from app.services.rewards_service import award_points

NOW = datetime(2026, 12, 5, 5, tzinfo=timezone.utc)


@pytest.fixture
def db(monkeypatch):
    engine = create_engine('sqlite://', connect_args={'check_same_thread': False}, poolclass=StaticPool)
    @event.listens_for(engine, 'connect')
    def foreign_keys(connection, _):
        connection.execute('PRAGMA foreign_keys=ON')
    Base.metadata.create_all(engine, tables=[
        User.__table__, UserGameProfile.__table__, PointTransaction.__table__, MinigameRewardRound.__table__,
        UserPet.__table__, PetEvent.__table__, DailyTask.__table__, PetInventory.__table__, PetEquipment.__table__,
    ])
    session = sessionmaker(bind=engine, expire_on_commit=False)()
    session.add_all([User(id=i, email=f'coins{i}@example.test', username=f'coins{i}', hashed_password='test', current_jlpt_level='N3') for i in [1, 2]])
    session.commit()
    monkeypatch.setattr(rewards.settings, 'minigame_daily_coin_cap', 100)
    monkeypatch.setattr(rewards, 'now_utc', lambda: NOW)
    yield session
    session.close()
    engine.dispose()


def start(db, client='one', user=1, game='falling', now=NOW):
    return rewards.start_round(db, user, StartRound(user_id=user, client_id=client, game=game, level='N3'), now)


def finish(db, ticket, correct=5, mistakes=0, reason='completed', now=NOW+timedelta(seconds=10), user=1, elapsed=10000):
    return rewards.finish_round(db, user, ticket['id'], FinishRound(correct=correct, mistakes=mistakes, reason=reason, elapsed_ms=elapsed), now)


@pytest.mark.parametrize('game', ['falling', 'shiritori', 'cipher', 'memory', 'battle', 'workshop', 'wordsearch', 'ninja', 'missing'])
def test_all_games_share_daily_wallet_and_ledger(db, game):
    award_points(db, 1, 20, 'daily', 'daily', 'test', 'daily:test')
    result = finish(db, start(db, game=game))
    assert result['coins'] == 20 and result['balance'] == 40
    assert result['breakdown'] == dict(base=5, correct=10, perfect=5, capped=0)
    assert db.query(PointTransaction).filter_by(user_id=1).count() == 2
    assert db.get(User, 1).updated_at is None
    profile = db.query(UserGameProfile).filter_by(user_id=1).one()
    assert profile.current_streak == 0, 'Minigames must not complete daily tasks or advance their streak.'


def test_duplicate_start_and_finish_are_idempotent_even_with_changed_body(db):
    ticket = start(db)
    assert start(db)['id'] == ticket['id']
    first = finish(db, ticket)
    again = finish(db, ticket, correct=1, mistakes=3)
    assert first['coins'] == again['coins'] == 20
    assert first['transaction_id'] == again['transaction_id']
    assert db.query(PointTransaction).count() == 1
    award_points(db, 1, -10, 'purchase', 'purchase', 'test', 'purchase:test')
    assert finish(db, ticket)['balance'] == 10


@pytest.mark.parametrize('reason', ['lives', 'exhausted', 'endsN'])
def test_natural_end_still_rewards_effort(db, reason):
    result = finish(db, start(db), correct=2, mistakes=3, reason=reason)
    assert result['coins'] == 9
    assert result['breakdown']['perfect'] == 0


@pytest.mark.parametrize('correct,mistakes,expected', [(1, 0, 7), (5, 1, 15), (4, 0, 13), (500, 0, 20)])
def test_breakdown_and_per_round_limit(db, correct, mistakes, expected):
    assert finish(db, start(db), correct, mistakes)['coins'] == expected


@pytest.mark.parametrize('correct,reason,elapsed,status', [(0, 'lives', 10000, 'insufficient'), (5, 'quit', 10000, 'quit')])
def test_no_reward_for_quitting_or_ineligible_results(db, correct, reason, elapsed, status):
    result = finish(db, start(db), correct=correct, reason=reason, elapsed=elapsed)
    assert result['status'] == status and result['coins'] == 0
    assert db.query(PointTransaction).count() == 0


def test_too_fast_and_future_duration(db):
    ticket = start(db)
    with pytest.raises(Exception) as error:
        finish(db, ticket, now=NOW+timedelta(seconds=1))
    assert error.value.status_code == 422
    assert finish(db, ticket, now=NOW+timedelta(seconds=4), elapsed=4000)['coins'] == 20


def test_daily_cap_partial_zero_and_reset_vietnam_midnight(db, monkeypatch):
    monkeypatch.setattr(rewards.settings, 'minigame_daily_coin_cap', 25)
    assert finish(db, start(db))['coins'] == 20
    result = finish(db, start(db, 'two'))
    assert result['coins'] == 5 and result['status'] == 'capped' and result['breakdown']['capped'] == 15
    assert finish(db, start(db, 'three'))['status'] == 'daily_cap'
    assert rewards.overview(db, 1, datetime(2026, 12, 5, 16, 59, tzinfo=timezone.utc))['earned_today'] == 25
    midnight = datetime(2026, 12, 5, 17, 0, tzinfo=timezone.utc)
    assert rewards.overview(db, 1, midnight)['earned_today'] == 0
    assert finish(db, start(db, 'tomorrow', now=midnight), now=midnight+timedelta(seconds=10))['coins'] == 20


def test_disabled_rewards_and_account_isolation(db, monkeypatch):
    monkeypatch.setattr(rewards.settings, 'minigame_daily_coin_cap', 0)
    ticket = start(db)
    with pytest.raises(Exception) as error:
        finish(db, ticket, user=2)
    assert error.value.status_code == 404
    assert finish(db, ticket)['coins'] == 0
    assert rewards.overview(db, 2)['earned_today'] == 0
    with pytest.raises(Exception) as error:
        rewards.start_round(db, 2, StartRound(user_id=1, client_id='x', game='memory', level='N5'))
    assert error.value.status_code == 403


def test_expiration_and_single_active_round(db):
    ticket = start(db)
    assert finish(db, ticket, now=NOW+timedelta(hours=3))['status'] == 'expired'
    second = start(db, 'two')
    start(db, 'three')
    assert finish(db, second)['status'] == 'superseded'
    assert db.query(MinigameRewardRound).filter_by(finished_at=None).count() == 1


def test_pet_exp_uses_valid_receipts_even_when_gold_is_capped(db, monkeypatch):
    monkeypatch.setattr(rewards.settings, 'minigame_daily_coin_cap', 0)
    monkeypatch.setattr(pet_service, '_clock', lambda: (NOW, pet_service.app_day(NOW)))
    pet_service.adopt(db, 1, 'cat')
    pet_service.adopt(db, 2, 'dog')
    assert finish(db, start(db, 'quit'), reason='quit')['status'] == 'quit'
    assert finish(db, start(db, 'empty'), correct=0)['status'] == 'insufficient'
    for serial in ('a', 'b', 'c'):
        ticket = start(db, serial)
        result = finish(db, ticket)
        assert finish(db, ticket) == result
        assert (result['status'], result['coins']) == ('daily_cap', 0)
    assert finish(db, start(db, 'other', user=2), user=2)['coins'] == 0
    assert db.get(UserPet, 1).exp == 6
    assert db.get(UserPet, 2).exp == 3
    assert db.query(PetEvent).filter_by(user_id=1, source='minigame').count() == 2
    assert db.query(PointTransaction).count() == 0


@pytest.mark.parametrize('data', [dict(correct=-1), dict(correct=501), dict(mistakes=-1), dict(correct=True), dict(elapsed_ms=7200001), dict(coins=10000), dict(reason='playing')])
def test_api_rejects_forged_amounts_invalid_counts_and_types(data):
    payload = dict(correct=5, mistakes=0, elapsed_ms=10000, reason='completed')
    payload.update(data)
    with pytest.raises(ValidationError):
        FinishRound(**payload)


def test_start_conflict_and_user_delete_cascades(db):
    start(db)
    with pytest.raises(Exception) as error:
        start(db, game='memory')
    assert error.value.status_code == 409
    db.query(User).filter_by(id=1).delete(synchronize_session=False)
    db.flush()
    assert db.query(MinigameRewardRound).count() == 0


def test_only_current_or_easier_levels_can_register_rewards(db):
    for level in ('N5', 'N4', 'N3'):
        rewards.start_round(db, 1, StartRound(user_id=1, client_id=level, game='memory', level=level))
    for level in ('N2', 'N1'):
        with pytest.raises(Exception) as error:
            rewards.start_round(db, 1, StartRound(user_id=1, client_id=level, game='memory', level=level))
        assert error.value.status_code == 422


def test_routes_commit_wallet_once_and_rollback_on_commit_failure(db, monkeypatch):
    app = FastAPI()
    app.include_router(router, prefix='/api')
    app.dependency_overrides[get_db] = lambda: db
    def user(x_test_user: int = Header(1)):
        return db.get(User, x_test_user)
    app.dependency_overrides[get_current_active_user] = user
    client = TestClient(app, raise_server_exceptions=False)
    root = '/api/minigames/rewards'
    ticket = client.post(root+'/rounds', json=dict(user_id=1, client_id='http', game='memory', level='N5')).json()
    monkeypatch.setattr(rewards, 'now_utc', lambda: NOW+timedelta(seconds=10))
    payload = dict(correct=5, mistakes=0, elapsed_ms=10000, reason='completed')
    url = root+f"/rounds/{ticket['id']}/finish"
    assert client.post(url, json=payload, headers={'x-test-user': '2'}).status_code == 404
    assert client.post(url, json={**payload, 'coins': 999}).status_code == 422
    original_commit = db.commit
    monkeypatch.setattr(db, 'commit', lambda: (_ for _ in ()).throw(RuntimeError('test commit failed')))
    assert client.post(url, json=payload).status_code == 500
    assert db.query(PointTransaction).count() == 0
    monkeypatch.setattr(db, 'commit', original_commit)
    assert client.post(url, json=payload).json()['balance'] == 20
    assert client.post(url, json=payload).json()['balance'] == 20
    assert client.get(root).json()['earned_today'] == 20


def test_migration_upgrade_twice_preserves_existing_users():
    path = Path(__file__).parents[1]/'alembic/versions/0033_minigame_rewards.py'
    spec = importlib.util.spec_from_file_location('coin_migration', path)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    engine = create_engine('sqlite://')
    with engine.begin() as connection:
        User.__table__.create(connection)
        migration.op = Operations(MigrationContext.configure(connection))
        migration.upgrade()
        migration.upgrade()
        assert 'minigame_reward_rounds' in inspect(connection).get_table_names()
        assert len(inspect(connection).get_indexes('minigame_reward_rounds')) == 1
    engine.dispose()
