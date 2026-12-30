"""Verify the installed PostgreSQL coin schema in an always-rolled-back transaction.

No existing accounts are used, no user balance is committed, and explicit fixture
IDs avoid advancing user sequences. Run from backend: python scripts/verify_minigame_rewards.py
"""
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from fastapi import HTTPException
from sqlalchemy import text
from sqlalchemy.orm import Session
from app.api.minigame_rewards import StartRound, FinishRound
from app.core.database import engine
from app.models.database import User, MinigameRewardRound, PointTransaction, UserGameProfile
from app.services import minigame_rewards as rewards
from app.services.rewards_service import award_points


def totals():
    with engine.connect() as db:
        return {table: db.execute(text(f'SELECT count(*) FROM {table}')).scalar_one()
                for table in ('users', 'documents', 'minigame_reward_rounds', 'point_transactions', 'user_game_profiles')}


def main():
    assert engine.dialect.name == 'postgresql'
    before = totals()
    accounts = [2_000_000_001, 2_000_000_002]
    now = datetime.now(timezone.utc)
    with engine.connect() as connection:
        transaction = connection.begin()
        db = Session(bind=connection, join_transaction_mode='create_savepoint')
        try:
            assert db.query(User).filter(User.id.in_(accounts)).count() == 0, 'Fixture IDs already exist; no changes made.'
            db.add_all([User(id=key, email=f'rollback-coins-{index}@example.test', username=f'rollback-coins-{index}', hashed_password='not-a-login', current_jlpt_level='N5') for index, key in enumerate(accounts)])
            db.commit()  # Releases a savepoint, never the outer transaction.
            finish = FinishRound(correct=5, mistakes=0, reason='completed', elapsed_ms=10000)
            first = None
            for index in range(6):
                ticket = rewards.start_round(db, accounts[0], StartRound(user_id=accounts[0], client_id=f'rollback-{index}', game='falling', level='N5'), now-timedelta(seconds=10))
                result = rewards.finish_round(db, accounts[0], ticket['id'], finish, now)
                if first is None:
                    first = ticket
                    assert result['coins'] == 20
                    try:
                        rewards.finish_round(db, accounts[1], ticket['id'], finish, now)
                    except HTTPException as error:
                        assert error.status_code == 404
                    else:
                        raise AssertionError('Cross-account receipt was accepted')
                    award_points(db, accounts[0], -10, 'test purchase', 'purchase', 'rollback', 'rollback-purchase')
                    assert rewards.finish_round(db, accounts[0], ticket['id'], finish, now)['balance'] == 10
                db.commit()
            expected = min(100, rewards.settings.minigame_daily_coin_cap)
            # Defaults must be in use for this repeatable smoke check.
            assert rewards.settings.minigame_daily_coin_cap == 100, 'Smoke assumes a 100-coin cap; all fixture writes will still roll back.'
            assert result['status'] == 'daily_cap' and result['earned_today'] == expected
            assert db.query(PointTransaction).filter_by(user_id=accounts[0], reason='minigame_reward').count() == 5
            assert db.query(UserGameProfile).filter_by(user_id=accounts[0]).one().points_balance == 90
            assert db.query(MinigameRewardRound).filter_by(user_id=accounts[1]).count() == 0
        finally:
            db.close()
            transaction.rollback()
    after = totals()
    assert before == after
    output = {'postgresql': 'passed', 'shared_wallet': True, 'duplicate_claim': 'one transaction',
              'other_account': '404', 'daily_cap': 100, 'all_fixture_writes': 'rolled back', 'row_counts_unchanged': True}
    path = Path(__file__).resolve().parents[2]/'tmp/minigame-coins-postgresql.json'
    path.write_text(json.dumps(output, indent=2)+'\n', encoding='utf8')
    print(json.dumps(output))


if __name__ == '__main__':
    main()
