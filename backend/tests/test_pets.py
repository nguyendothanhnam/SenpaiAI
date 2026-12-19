import importlib.util
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
from threading import Barrier

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.api import pets
from app.core import pet_config as policy
from app.core.auth import create_access_token
from app.core.database import Base, get_db
from app.models.database import DailyTask, PetEquipment, PetEvent, PetInventory, PointTransaction, User, UserGameProfile, UserPet
from app.services import pet_service as service
from app.services.rewards_service import RewardsError, award_points


@pytest.fixture
def sandbox(tmp_path, monkeypatch):
    engine = sa.create_engine(f"sqlite:///{(tmp_path / 'pets.db').as_posix()}")

    @sa.event.listens_for(engine, "connect")
    def foreign_keys(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")

    Base.metadata.create_all(engine, tables=[
        User.__table__, DailyTask.__table__, UserGameProfile.__table__,
        PointTransaction.__table__, UserPet.__table__, PetEvent.__table__, PetInventory.__table__, PetEquipment.__table__,
    ])
    sessions = sessionmaker(engine, autoflush=False)
    with sessions.begin() as db:
        db.add_all([User(email=f"{name}@example.test", username=name, hashed_password="test") for name in ("mika", "taro")])
        db.flush()
        owner, other = db.scalars(sa.select(User.id).order_by(User.id)).all()
    clock = [datetime(2026, 12, 19, 5, tzinfo=timezone.utc)]
    monkeypatch.setattr(service.settings, "app_timezone", "Asia/Ho_Chi_Minh")
    monkeypatch.setattr(service, "_clock", lambda: (clock[0], service.app_day(clock[0])))
    yield sessions, owner, other, clock
    engine.dispose()


def _assert_error(code, function, *args):
    with pytest.raises(RewardsError) as error:
        function(*args)
    assert error.value.code == code


def _study(db, user_id, now, source="daily", source_id="123"):
    service.record_learning(db, user_id, source, source_id, service.app_day(now), now)


def test_opt_in_name_validation_and_account_isolation_through_api(sandbox):
    sessions, owner, other, clock = sandbox
    app = FastAPI()
    app.include_router(pets.router, prefix="/api")

    def get_test_db():
        with sessions() as db:
            yield db

    app.dependency_overrides[get_db] = get_test_db
    profile = f"/api/pets/{owner}"
    endpoint = f"{profile}/actions"
    with TestClient(app) as client:
        assert client.get(profile).status_code == 403
        client.headers["Authorization"] = f"Bearer {create_access_token({'sub': 'mika@example.test'})}"
        assert client.get(profile).json()["pet"] is None
        for invalid in (
            {"action": "adopt", "species": "fox"},
            {"action": "adopt", "species": "cat", "exp": 999},
            {"action": "adopt", "species": "cat", "user_id": other},
            {"action": "adopt", "species": "cat", "name": " \nMika"},
            {"action": "adopt", "species": "cat", "name": "猫" * 25},
            {"action": "adopt", "species": "cat", "name": "<Mika>"},
        ):
            assert client.post(endpoint, json=invalid).status_code == 422
        adopted = client.post(endpoint, json={"action": "adopt", "species": "cat", "name": " Me\u0300o Hana "})
        assert adopted.status_code == 200
        assert adopted.json()["pet"]["name"] == "Mèo Hana"
        assert adopted.json()["pet"]["adopted_at"]
        assert adopted.json()["pet"]["level"] == 1
        assert client.post(endpoint, json={"action": "adopt", "species": "cat"}).json() == adopted.json()
        assert client.post(endpoint, json={"action": "adopt", "species": "dog"}).status_code == 409
        renamed = client.post(endpoint, json={"action": "rename", "name": "春 - Hana"})
        assert renamed.json()["pet"]["name"] == "春 - Hana"
        assert client.post(endpoint, json={"action": "set_enabled", "enabled": "false"}).status_code == 422
        assert client.post(endpoint, json={"action": "feed", "day": service.app_day(clock[0]).isoformat(), "price": 0}).status_code == 422
        client.headers["Authorization"] = f"Bearer {create_access_token({'sub': 'taro@example.test'})}"
        assert client.get(profile).status_code == 403
        assert client.post(endpoint, json={"action": "set_enabled", "enabled": False}).status_code == 403
        assert client.get(f"/api/pets/{other}").json()["pet"] is None
        response = client.post(f"/api/pets/{other}/actions", json={"action": "adopt", "species": "dog"})
        assert response.json()["pet"]["species"] == "dog"


@pytest.mark.parametrize(("age", "expected"), [
    (timedelta(), (65, 65, "normal")),
    (timedelta(hours=12), (61, 62, "normal")),
    (timedelta(days=2), (49, 55, "normal")),
    (timedelta(days=3), (41, 50, "hungry")),
    (timedelta(days=7), (20, 30, "sleeping")),
    (timedelta(days=30), (20, 30, "sleeping")),
])
def test_lazy_decay_does_not_write(sandbox, age, expected):
    sessions, owner, _, clock = sandbox
    with sessions.begin() as db:
        service.adopt(db, owner, "cat")
    clock[0] += age
    with sessions() as db:
        view = service.state(db, owner)["pet"]
        row = db.get(UserPet, owner)
        assert (view["satiety"], view["happiness"], view["mood"]) == expected
        assert (row.satiety_value, row.happiness) == (65, 65)


def test_pause_freeze_wake_and_minimum_happiness(sandbox):
    sessions, owner, _, clock = sandbox
    with sessions.begin() as db:
        service.adopt(db, owner, "dog")
        db.get(UserPet, owner).happiness = 26
    clock[0] += timedelta(days=2)
    with sessions.begin() as db:
        paused = service.set_enabled(db, owner, False)["pet"]
        assert (paused["satiety"], paused["happiness"]) == (49, 25)
        _assert_error("pet_paused", service.feed, db, owner, service.app_day(clock[0]))
    clock[0] += timedelta(days=20)
    with sessions.begin() as db:
        _study(db, owner, clock[0], source_id="while-paused")
        view = service.state(db, owner)["pet"]
        assert (view["satiety"], view["happiness"], view["exp"]) == (49, 25, 0)
        resumed = service.set_enabled(db, owner, True)["pet"]
        assert (resumed["satiety"], resumed["happiness"], resumed["mood"]) == (49, 25, "normal")
        assert db.query(PetEvent).count() == 0
    clock[0] += timedelta(days=7)
    with sessions.begin() as db:
        assert service.state(db, owner)["pet"]["mood"] == "sleeping"
        _study(db, owner, clock[0])
        view = service.state(db, owner)["pet"]
        assert (view["satiety"], view["happiness"], view["mood"], view["exp"]) == (32, 30, "hungry", 18)


def test_concurrent_feed_single_debit_and_event(sandbox):
    sessions, owner, _, clock = sandbox
    day = service.app_day(clock[0])
    with sessions.begin() as db:
        service.adopt(db, owner, "dog")
        award_points(db, owner, policy.FOOD_PRICE, "test", "test", None, "seed")
    start = Barrier(2)

    def worker():
        with sessions.begin() as db:
            start.wait(timeout=5)
            return service.feed(db, owner, day)["pet"]

    with ThreadPoolExecutor(max_workers=2) as pool:
        calls = [pool.submit(worker) for _ in range(2)]
        for call in calls:
            pet = call.result(timeout=10)
            assert (pet["satiety"], pet["happiness"], pet["points_balance"]) == (89, 69, 0)
            assert pet["fed_today"] and not pet["can_feed"]
    with sessions() as db:
        tx = db.query(PointTransaction).filter_by(reason="pet_food").one()
        event = db.query(PetEvent).filter_by(source="food").one()
        assert tx.amount == event.gold_delta == -policy.FOOD_PRICE
        assert tx.idempotency_key == event.idempotency_key


def test_food_limits_wallet_atomicity_and_local_midnight(sandbox):
    sessions, owner, other, clock = sandbox
    clock[0] = datetime(2026, 12, 19, 16, 59, tzinfo=timezone.utc)
    day = service.app_day(clock[0])
    with sessions.begin() as db:
        service.adopt(db, owner, "cat")
        service.adopt(db, other, "dog")
        _assert_error("insufficient_points", service.feed, db, owner, day)
        award_points(db, owner, 2 * policy.FOOD_PRICE, "test", "test", None, "seed")
        award_points(db, other, policy.FOOD_PRICE - 1, "test", "test", None, "other-seed")
        _assert_error("insufficient_points", service.feed, db, other, day)
    with sessions() as db:
        assert service.feed(db, owner, day)["pet"]["fed_today"]
        db.rollback()
    with sessions.begin() as db:
        assert db.query(PetEvent).count() == 0
        assert db.get(UserGameProfile, owner).points_balance == 2 * policy.FOOD_PRICE
        service.feed(db, owner, day)
        service.set_enabled(db, owner, False)
        service.set_enabled(db, owner, True)
        assert service.feed(db, owner, day)["pet"]["points_balance"] == policy.FOOD_PRICE
    clock[0] += timedelta(minutes=1)
    new_day = service.app_day(clock[0])
    assert new_day == day + timedelta(days=1)
    with sessions.begin() as db:
        _assert_error("pet_day_changed", service.feed, db, owner, day)
        result = service.feed(db, owner, new_day)["pet"]
        assert (result["satiety"], result["points_balance"]) == (100, 0)
        assert service.state(db, other)["pet"]["points_balance"] == policy.FOOD_PRICE - 1
    clock[0] += timedelta(days=1)
    with sessions.begin() as db:
        pet = db.get(UserPet, owner)
        pet.satiety_value = pet.happiness = 100
        pet.state_updated_at = clock[0]
        db.flush()
        _assert_error("pet_is_full", service.feed, db, owner, service.app_day(clock[0]))
        assert db.query(PetEvent).filter_by(source="food").count() == 2


def test_learning_caps_bonus_and_level_progression(sandbox):
    sessions, owner, other, clock = sandbox
    with sessions.begin() as db:
        service.adopt(db, owner, "cat")
        service.adopt(db, other, "dog")
        for key in ("a", "a", "b", "c"):
            _study(db, owner, clock[0], "minigame", key)
        assert service.state(db, owner)["pet"]["exp"] == 6
        assert service.state(db, owner)["pet"]["satiety"] == 65
        _study(db, owner, clock[0])
        _study(db, owner, clock[0], source_id="a-different-task-on-the-same-day")
        view = service.state(db, owner)["pet"]
        assert (view["exp"], view["satiety"], view["happiness"], view["mood"]) == (25, 77, 70, "happy")
        assert db.query(PetEvent).filter_by(user_id=owner).count() == 3
        assert service.state(db, other)["pet"]["exp"] == 0
        db.get(UserPet, owner).exp = 39
    clock[0] += timedelta(days=1)
    with sessions.begin() as db:
        _study(db, owner, clock[0], source_id="next")
        view = service.state(db, owner)["pet"]
        assert (view["level"], view["level_start_exp"], view["next_level_exp"]) == (2, 40, 100)
        assert db.get(UserPet, owner).level == 2
        db.get(UserPet, owner).exp = policy.MAX_EXP - 1
    clock[0] += timedelta(days=1)
    with sessions.begin() as db:
        _study(db, owner, clock[0], source_id="final")
        view = service.state(db, owner)["pet"]
        assert (view["exp"], view["level"], view["next_level_exp"]) == (policy.MAX_EXP, policy.MAX_LEVEL, None)


def test_legacy_claim_and_auto_exp_share_daily_key(sandbox):
    sessions, owner, _, clock = sandbox
    with sessions.begin() as db:
        service.adopt(db, owner, "cat")
    clock[0] += timedelta(hours=1)
    day = service.app_day(clock[0])
    with sessions.begin() as db:
        task = DailyTask(user_id=owner, task_date=day, total_items=1, status="completed", completed_at=clock[0])
        db.add(task)
        db.flush()
        assert service.state(db, owner)["pet"]["study_ready"]
        claimed = service.claim_study(db, owner, day)["pet"]["exp"]
        _study(db, owner, clock[0], source_id=str(task.id))
        assert service.claim_study(db, owner, day)["pet"]["exp"] == claimed
        assert db.query(PetEvent).count() == 1


def _migration(filename, connection):
    path = Path(__file__).parents[1] / "alembic" / "versions" / filename
    spec = importlib.util.spec_from_file_location(path.stem, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    module.op = Operations(MigrationContext.configure(connection))
    return module


def test_additive_migration_backfills_legacy_rows_and_repeats():
    legacy = sa.create_engine("sqlite://")
    with legacy.begin() as connection:
        connection.exec_driver_sql("PRAGMA foreign_keys=ON")
        User.__table__.create(connection)
        connection.execute(User.__table__.insert().values(id=1, username="legacy", email="legacy@example.test", hashed_password="test"))
        _migration("0035_user_pets.py", connection).upgrade()
        connection.exec_driver_sql("INSERT INTO user_pets (user_id, species, enabled, exp, satiety) VALUES (1, 'cat', true, 300, 64)")
        migration = _migration("0036_pet_mvp.py", connection)
        assert (migration.down_revision, migration.revision) == ("0035", "0036")
        migration.upgrade()
        pet = connection.execute(sa.select(
            UserPet.exp, UserPet.level, UserPet.satiety_value, UserPet.happiness, UserPet.adopted_at, UserPet.state_updated_at,
        )).mappings().one()
        assert (pet["exp"], pet["level"], pet["satiety_value"], pet["happiness"]) == (300, 5, 64, 65)
        assert pet["adopted_at"] is not None and pet["state_updated_at"] is not None
        connection.execute(UserPet.__table__.update().values(name="Hana", happiness=Decimal("70.500000")))
        connection.execute(PetEvent.__table__.insert().values(
            user_id=1, source="daily", source_id="1", app_day=datetime.now().date(), base_exp=18,
            bonus_exp=0, eligible_base_exp=0, gold_delta=0, idempotency_key="migration-event",
            created_at=datetime.now(timezone.utc),
        ))
        migration.upgrade()
        assert connection.execute(sa.select(UserPet.name, UserPet.happiness)).one() == ("Hana", Decimal("70.500000"))
        assert connection.execute(sa.select(PetEvent.id)).scalar_one() == 1
        connection.execute(User.__table__.delete().where(User.id == 1))
        assert connection.execute(sa.select(UserPet.user_id)).first() is None
        assert connection.execute(sa.select(PetEvent.id)).first() is None
    legacy.dispose()
