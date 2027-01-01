import importlib.util
from concurrent.futures import ThreadPoolExecutor
from dataclasses import replace
from datetime import datetime, timedelta, timezone
from pathlib import Path
from threading import Barrier
from uuid import uuid4

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.api.minigame_rewards import FinishRound, StartRound
from app.api.pets import router
from app.core import pet_config, pet_shop_config as policy
from app.core.auth import create_access_token
from app.core.database import Base, get_db
from app.models.database import (
    DailyTask, MinigameRewardRound, PetEquipment, PetEvent, PetInventory,
    PointTransaction, User, UserGameProfile, UserPet, UserUnlockedItem,
)
from app.services import minigame_rewards as games, pet_buffs, pet_service, pet_shop
from app.services.rewards_service import RewardsError, award_points


@pytest.fixture
def shop(tmp_path, monkeypatch):
    engine = sa.create_engine(f"sqlite:///{(tmp_path / 'pet_shop.db').as_posix()}")

    @sa.event.listens_for(engine, "connect")
    def foreign_keys(connection, _):
        connection.execute("PRAGMA foreign_keys=ON")

    models = [User, DailyTask, MinigameRewardRound, UserGameProfile, PointTransaction, UserUnlockedItem,
              UserPet, PetInventory, PetEquipment, PetEvent]
    Base.metadata.create_all(engine, tables=[model.__table__ for model in models])
    sessions = sessionmaker(engine, autoflush=False)
    clock = [datetime(2026, 12, 19, 5, tzinfo=timezone.utc)]
    monkeypatch.setattr(pet_service, "_clock", lambda: (clock[0], pet_service.app_day(clock[0])))
    monkeypatch.setattr(policy.settings, "app_timezone", "Asia/Ho_Chi_Minh")
    monkeypatch.setattr(policy.settings, "pet_gold_charm_enabled", False)
    monkeypatch.setattr(policy.settings, "pet_time_ticket_enabled", False)
    monkeypatch.setattr(policy.settings, "minigame_daily_coin_cap", 100)
    with sessions.begin() as db:
        db.add_all([User(id=i, email=f"pet-shop{i}@example.test", username=f"pet-shop{i}", hashed_password="test")
                    for i in (1, 2)])
        db.flush()
        pet_service.adopt(db, 1, "cat")
        pet_service.adopt(db, 2, "dog")
        award_points(db, 1, 2000, "seed", "test", None, "shop:seed")
    yield sessions, clock
    engine.dispose()


def _raise(code, method, *args):
    with pytest.raises(RewardsError) as error:
        method(*args)
    assert error.value.code == code


def _buy(db, clock, item_id, user=1, key=None):
    price = policy.PET_CATALOG[item_id].price
    return pet_shop.purchase(db, user, item_id, pet_service.app_day(clock[0]), price, key or uuid4())


def _level(db, user=1, level=7):
    pet = db.get(UserPet, user)
    pet.exp = pet_config.level_threshold(level)
    pet.level = level
    db.flush()


def _round(db, now, client_id, user=1, game="falling", **kwargs):
    body = StartRound(user_id=user, game=game, level="N5", client_id=client_id, **kwargs)
    return games.start_round(db, user, body, now)


def _finish(db, now, receipt, user=1, correct=3, mistakes=1, reason="completed"):
    body = FinishRound(correct=correct, mistakes=mistakes, reason=reason, elapsed_ms=1_000, client_id=receipt.get("client_id"))
    return games.finish_round(db, user, receipt["id"], body, now + timedelta(seconds=10))


def test_catalog_quote_unlock_ownership_and_wallet(shop):
    sessions, clock = shop
    today = pet_service.app_day(clock[0])
    with sessions.begin() as db:
        items = {row["id"]: row for row in pet_shop.snapshot(db, 1)["items"]}
        assert items["rice_porridge"]["price"] == 8
        assert items["rice_porridge"]["name_ja"] == "おかゆ"
        assert items["rice_porridge"]["can_purchase"] and not items["rice_porridge"]["owned"]
        assert not items["lucky_charm"]["enabled"] and not items["time_ticket"]["enabled"]
        _raise("pet_item_locked", _buy, db, clock, "ribbon_hat")
        _raise("pet_price_changed", pet_shop.purchase, db, 1, "rice_porridge", today, 1, uuid4())
        _raise("insufficient_points", _buy, db, clock, "rice_porridge", 2)
        award_points(db, 2, 7, "seed", "test", None, "shop:short-balance")
        _raise("insufficient_points", _buy, db, clock, "rice_porridge", 2)
        assert db.get(UserGameProfile, 2).points_balance == 7
        _level(db)
        _raise("pet_item_locked", _buy, db, clock, "study_vest")
        db.add_all([PetEvent(
            user_id=1, source="daily", source_id=str(offset), app_day=today - timedelta(days=offset),
            base_exp=18, bonus_exp=0, eligible_base_exp=0, gold_delta=0,
            idempotency_key=f"study-day:{offset}", created_at=clock[0] - timedelta(days=offset),
        ) for offset in range(7)])
        db.flush()
        key = uuid4()
        paid = _buy(db, clock, "ribbon_hat", key=key)
        assert paid["points_balance"] == 1900 and paid["quantity"] == 1
        assert _buy(db, clock, "ribbon_hat", key=key)["replayed"]
        _raise("pet_request_conflict", _buy, db, clock, "study_vest", 1, key)
        _raise("pet_already_owned", _buy, db, clock, "ribbon_hat")
        assert _buy(db, clock, "study_vest")["quantity"] == 1
        assert db.query(UserUnlockedItem).count() == 0
        assert db.query(PointTransaction).filter_by(ref_type="pet_purchase").count() == 2
        assert db.query(PetInventory).filter_by(user_id=2).count() == 0


def test_shop_api_rolls_back_post_debit_failure_and_checks_account(shop):
    sessions, clock = shop
    engine = sessions.kw["bind"]
    app = FastAPI()
    app.include_router(router, prefix="/api")

    def get_test_db():
        with sessions() as db:
            yield db

    app.dependency_overrides[get_db] = get_test_db
    day = pet_service.app_day(clock[0]).isoformat()
    key = str(uuid4())
    payload = {"item_id": "rice_porridge", "day": day, "expected_price": 8}

    def fail_stock(_, __, statement, *args):
        if statement.startswith("INSERT INTO pet_inventory"):
            raise RuntimeError("Injected stock write failure after wallet debit")

    with TestClient(app, raise_server_exceptions=False) as client:
        client.headers["Authorization"] = f"Bearer {create_access_token({'sub': 'pet-shop1@example.test'})}"
        assert client.get("/api/pets/2/shop").status_code == 403
        assert client.put("/api/pets/2/equipment/hat", json={"item_id": None}).status_code == 403
        endpoint = "/api/pets/1/purchases"
        assert client.post(endpoint, json=payload).status_code == 422
        assert client.post(endpoint, json={**payload, "effects": {}}, headers={"Idempotency-Key": key}).status_code == 422
        sa.event.listen(engine, "before_cursor_execute", fail_stock)
        try:
            assert client.post(endpoint, json=payload, headers={"Idempotency-Key": key}).status_code == 500
        finally:
            sa.event.remove(engine, "before_cursor_execute", fail_stock)
        with sessions() as db:
            assert db.get(UserGameProfile, 1).points_balance == 2000
            assert db.query(PetInventory).count() == db.query(PetEvent).count() == 0
        assert client.post(endpoint, json=payload, headers={"Idempotency-Key": key}).json()["points_balance"] == 1992
        feed = client.post("/api/pets/1/feed", json={"item_id": "rice_porridge", "day": day},
                           headers={"Idempotency-Key": str(uuid4())})
        assert feed.status_code == 200 and feed.json()["pet"]["happiness"] == 69
        assert client.get("/api/pets/1/inventory").json()["items"] == []


def test_concurrent_buy_and_use_are_once_each_and_share_legacy_meal_limit(shop):
    sessions, clock = shop
    today = pet_service.app_day(clock[0])

    def race(operation):
        barrier = Barrier(2)

        def run():
            with sessions.begin() as db:
                barrier.wait(timeout=5)
                return operation(db)

        with ThreadPoolExecutor(max_workers=2) as pool:
            futures = [pool.submit(run) for _ in range(2)]
            return [future.result(timeout=10) for future in futures]

    key = uuid4()
    results = race(lambda db: _buy(db, clock, "rice_porridge", key=key))
    assert sorted(result["replayed"] for result in results) == [False, True]
    assert {result["transaction_id"] for result in results} == {results[0]["transaction_id"]}
    key = uuid4()
    results = race(lambda db: pet_shop.feed_item(db, 1, "rice_porridge", today, key))
    assert sorted(result["replayed"] for result in results) == [False, True]
    assert all(result["pet"]["satiety"] == 89 and result["quantity"] == 0 for result in results)
    with sessions.begin() as db:
        assert db.get(PetInventory, (1, "rice_porridge")).quantity == 0
        assert pet_service.feed(db, 1, today)["pet"]["points_balance"] == 1992
        assert db.query(PointTransaction).filter(PointTransaction.amount < 0).count() == 1
        assert db.query(PetEvent).filter_by(source="food_item").count() == 1
        _raise("pet_already_fed", pet_shop.feed_item, db, 1, "rice_porridge", today, uuid4())


def test_orders_stock_slots_and_exp_buff_caps(shop, monkeypatch):
    sessions, clock = shop
    today = pet_service.app_day(clock[0])
    with sessions.begin() as db:
        _level(db)
        _buy(db, clock, "ribbon_hat")
        _raise("pet_wrong_slot", pet_shop.equip, db, 1, "shirt", "ribbon_hat")
        _raise("pet_item_not_owned", pet_shop.equip, db, 2, "hat", "ribbon_hat")
        assert pet_shop.equip(db, 1, "hat", "ribbon_hat")["equipped"] == {"hat": "ribbon_hat"}
        assert pet_buffs.effective(db, db.get(UserPet, 1)).exp_percent == 0
        monkeypatch.setitem(policy.PET_CATALOG, "ribbon_hat", replace(
            policy.PET_CATALOG["ribbon_hat"], effects=policy.Effects(pet_exp_percent=90),
        ))
        assert pet_buffs.effective(db, db.get(UserPet, 1)).exp_percent == policy.MAX_EQUIPPED_EXP_PERCENT
        _buy(db, clock, "pumpkin_bites")
        pet_shop.feed_item(db, 1, "pumpkin_bites", today, uuid4())
        assert pet_shop.snapshot(db, 1)["buffs"]["next_study_exp"] == 3
        pet_service.record_learning(db, 1, "daily", "lesson", today, clock[0])
        xp = db.query(PetEvent).filter_by(source="daily").one()
        assert (xp.base_exp, xp.bonus_exp) == (18, 5)
        pet_service.record_learning(db, 1, "minigame", "round", today, clock[0])
        assert db.get(UserPet, 1).food_exp_bonus == 0
        assert db.query(PetEvent).filter_by(source="minigame").one().bonus_exp == 1
        assert pet_shop.equip(db, 1, "hat", None)["equipped"] == {}
        assert db.get(PetInventory, (1, "ribbon_hat")).quantity == 1
        for _ in range(policy.DAILY_ORDERS - 2):
            _buy(db, clock, "rice_porridge")
        _raise("pet_order_limit", _buy, db, clock, "rice_porridge")
        stock = db.get(PetInventory, (1, "rice_porridge"))
        stock.quantity = policy.MAX_CONSUMABLE_STOCK
        db.flush()
        _raise("pet_stock_full", _buy, db, clock, "rice_porridge")


def test_pumpkin_bonus_expires_at_app_midnight_even_for_an_earlier_task(shop):
    sessions, clock = shop
    clock[0] = datetime(2026, 12, 19, 16, 59, tzinfo=timezone.utc)
    today = pet_service.app_day(clock[0])
    with sessions.begin() as db:
        _level(db)
        _buy(db, clock, "pumpkin_bites")
        pet_shop.feed_item(db, 1, "pumpkin_bites", today, uuid4())
    clock[0] += timedelta(minutes=1)
    with sessions.begin() as db:
        assert pet_shop.snapshot(db, 1)["buffs"]["next_study_exp"] == 0
        pet_service.record_learning(db, 1, "daily", "prior-day", today, clock[0])
        assert db.query(PetEvent).filter_by(source="daily").one().bonus_exp == 1


@pytest.mark.parametrize("cap, expected", [(0, 0), (12, 1), (100, 2)])
def test_charm_gold_stays_inside_existing_caps_and_uses_one_stock_per_day(shop, monkeypatch, cap, expected):
    sessions, clock = shop
    monkeypatch.setattr(policy.settings, "pet_gold_charm_enabled", True)
    monkeypatch.setattr(policy.settings, "minigame_daily_coin_cap", cap)
    monkeypatch.setitem(policy.PET_CATALOG, "lucky_charm", replace(
        policy.PET_CATALOG["lucky_charm"], effects=policy.Effects(minigame_gold=99),
    ))
    with sessions.begin() as db:
        _level(db)
        for _ in range(2):
            _buy(db, clock, "lucky_charm")
        pet_shop.equip(db, 1, "charm", "lucky_charm")
        if cap == 100:
            perfect = _round(db, clock[0], "perfect", use_pet_buffs=True)
            result = _finish(db, clock[0], perfect, correct=5, mistakes=0)
            assert result["coins"] == games.MAXIMUM and result["pet_gold_bonus"] == 0
        receipt = _round(db, clock[0], "gold", use_pet_buffs=True)
        assert receipt["pet_gold_bonus_max"] == 2
        assert _round(db, clock[0], "gold", use_pet_buffs=True)["id"] == receipt["id"]
        with pytest.raises(HTTPException) as conflict:
            _round(db, clock[0], "gold")
        assert conflict.value.status_code == 409
        first = _finish(db, clock[0], receipt)
        assert first["coins"] == min(11, cap) + expected
        assert first["pet_gold_bonus"] == expected
        assert _finish(db, clock[0], receipt)["transaction_id"] == first["transaction_id"]
        second = _finish(db, clock[0], _round(db, clock[0], "next", use_pet_buffs=True))
        assert second["pet_gold_bonus"] == 0
        assert games.daily_earned(db, 1, clock[0]) <= cap
        assert db.get(PetInventory, (1, "lucky_charm")).quantity == 2 - bool(expected)
        assert db.query(PetEvent).filter_by(source="gold_buff").count() == bool(expected)


def test_charm_snapshot_requires_opt_in_and_does_not_survive_pet_pause(shop, monkeypatch):
    sessions, clock = shop
    monkeypatch.setattr(policy.settings, "pet_gold_charm_enabled", True)
    with sessions.begin() as db:
        _level(db)
        _buy(db, clock, "lucky_charm")
        bare = _round(db, clock[0], "legacy")
        pet_shop.equip(db, 1, "charm", "lucky_charm")
        assert "pet_gold_bonus_max" not in bare
        assert _finish(db, clock[0], bare)["coins"] == 11
        reserved = _round(db, clock[0], "reserved", use_pet_buffs=True)
        clock[0] += timedelta(seconds=1)
        pet_service.set_enabled(db, 1, False)
        pet_service.set_enabled(db, 1, True)
        assert _finish(db, clock[0], reserved)["pet_gold_bonus"] == 0
        assert db.get(PetInventory, (1, "lucky_charm")).quantity == 1


def test_timer_is_server_owned_receipt_bound_and_never_earns_gold_or_exp(shop, monkeypatch):
    sessions, clock = shop
    monkeypatch.setattr(policy.settings, "pet_time_ticket_enabled", True)
    monkeypatch.setitem(policy.PET_CATALOG, "time_ticket", replace(
        policy.PET_CATALOG["time_ticket"], effects=policy.Effects(minigame_seconds=99),
    ))
    now = clock[0]
    with sessions.begin() as db:
        _level(db)
        _buy(db, clock, "time_ticket")
        _buy(db, clock, "time_ticket")
        pet_shop.equip(db, 1, "timer", "time_ticket")
        with pytest.raises(HTTPException) as unsupported:
            _round(db, now, "unsupported", game="memory", mode="timed_practice", use_pet_buffs=True)
        assert unsupported.value.status_code == 422
        ticket = _round(db, now, "timed-1", mode="timed_practice", use_pet_buffs=True)
        assert ticket["duration_bonus_seconds"] == 3
        assert datetime.fromisoformat(ticket["deadline_at"]) == now + timedelta(seconds=63)
        assert _round(db, now, "timed-1", mode="timed_practice", use_pet_buffs=True) == ticket
        with pytest.raises(HTTPException) as forbidden:
            _finish(db, now, ticket, user=2)
        assert forbidden.value.status_code == 404
        with pytest.raises(HTTPException) as wrong_round:
            _finish(db, now, {**ticket, "client_id": "another-round"})
        assert wrong_round.value.status_code == 409
        result = _finish(db, now, ticket, correct=5, mistakes=0)
        assert result["status"] == "practice" and result["coins"] == 0
        second = _round(db, now, "timed-2", mode="timed_practice", use_pet_buffs=True)
        assert second["duration_bonus_seconds"] == 0
        assert second["deadline_at"] != ticket["deadline_at"]
        assert _finish(db, now + timedelta(seconds=61), second)["status"] == "expired"
        assert db.get(PetInventory, (1, "time_ticket")).quantity == 1
        assert db.get(UserPet, 1).exp == pet_config.level_threshold(7)
        assert db.query(PointTransaction).filter_by(ref_type="minigame").count() == 0
        assert db.query(PetEvent).filter_by(source="timer_buff").count() == 1
        next_day = now + timedelta(days=1)
        renewed = _round(db, next_day, "timed-3", mode="timed_practice", use_pet_buffs=True)
        assert renewed["duration_bonus_seconds"] == 3
        assert db.get(PetEquipment, (1, "timer")) is None


def test_migration_repeats_with_existing_rows_and_cascades():
    engine = sa.create_engine("sqlite://")

    def load(name, conn):
        path = Path(__file__).parents[1] / "alembic" / "versions" / name
        spec = importlib.util.spec_from_file_location(path.stem, path)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        module.op = Operations(MigrationContext.configure(conn))
        return module

    with engine.begin() as conn:
        conn.exec_driver_sql("PRAGMA foreign_keys=ON")
        User.__table__.create(conn)
        conn.execute(User.__table__.insert().values(id=1, email="legacy-shop@example.test", username="legacy", hashed_password="test"))
        load("0033_minigame_rewards.py", conn).upgrade()
        load("0035_user_pets.py", conn).upgrade()
        conn.exec_driver_sql("INSERT INTO user_pets (user_id, species) VALUES (1, 'cat')")
        load("0036_pet_mvp.py", conn).upgrade()
        conn.exec_driver_sql("INSERT INTO minigame_reward_rounds (id,user_id,client_id,game,level,started_at) VALUES ('old',1,'old','memory','N5',CURRENT_TIMESTAMP)")
        migration = load("0037_pet_shop.py", conn)
        assert migration.down_revision == "0036"
        migration.upgrade()
        conn.execute(PetInventory.__table__.insert().values(user_id=1, item_id="ribbon_hat", quantity=1))
        conn.execute(PetEquipment.__table__.insert().values(user_id=1, slot="hat", item_id="ribbon_hat"))
        migration.upgrade()
        assert conn.execute(sa.select(MinigameRewardRound.pet_context)).scalar_one() is None
        assert conn.execute(sa.select(PetInventory.quantity)).scalar_one() == 1
        conn.execute(User.__table__.delete().where(User.id == 1))
        assert not conn.execute(sa.select(PetInventory.user_id)).first()
        assert not conn.execute(sa.select(PetEquipment.user_id)).first()
    engine.dispose()
