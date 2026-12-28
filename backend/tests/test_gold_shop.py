from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from threading import Barrier
import uuid

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations

from app.api import admin_shop, rewards
from app.core.config import settings
from app.core.rewards_config import SHOP_CATALOG
from app.models import database as m
from app.services.gold_shop import defaults, seed
from app.services.rewards_service import equip
from test_ai_packages import fixture  # noqa: F401

ADMIN = "/api/admin/ai/shop"
SHOP = "/api/rewards/shop"
CODE = "sakura"
SKU = ADMIN + "/theme/" + CODE


@pytest.fixture
def store(fixture):
    client, factory, _, ids, headers = fixture
    client.app.include_router(admin_shop.router)
    client.app.include_router(rewards.router, prefix="/api")
    with factory.begin() as db:
        for uid in ids[1:]:
            db.add(m.UserGameProfile(user_id=uid, points_balance=3000))
        seed(db.connection())
    return client, factory, ids, headers


def edit(**fields):
    return dict({"price": 420, "for_sale": True, "display_order": 4, "version": 1,
                 "confirm": True, "reason": "catalog revision", "request_key": uuid.uuid4().hex}, **fields)


def purchase(client, headers, price, code=CODE):
    return client.post(SHOP + "/purchase", headers=headers, json={
        "item_type": "theme", "item_id": code, "expected_price": price, "equip": True})


def test_authority_strict_limits_default_and_history(store, monkeypatch):
    client, factory, (actor, *_), (admin, learner, _) = store
    for path in [ADMIN, SKU + "/history"]:
        assert client.get(path, headers=learner).status_code == 403
        assert client.get(path).status_code in (401,403)
    assert client.put(SKU, headers=learner, json=edit()).status_code == 403
    assert client.put(SKU, json=edit()).status_code in (401,403)
    monkeypatch.setattr(settings, "gold_shop_max_price", 800)
    for fields in [{"price":-1}, {"price":801}, {"price":True}, {"price":1.5}, {"price":"12"},
                   {"reason":" "}, {"confirm":False}, {"sale_price":9}, {"item_id":"x"}]:
        assert client.put(SKU, headers=admin, json=edit(**fields)).status_code == 422
    for fields in [{"price":1}, {"price":0,"for_sale":False}]:
        assert client.put(ADMIN+"/theme/classic", headers=admin, json=edit(**fields)).status_code == 409
    change = edit()
    assert client.put(SKU, headers=admin, json=change).is_success
    assert client.put(SKU, headers=admin, json=change).is_success
    assert client.put(SKU, headers=admin, json=edit()).status_code == 409
    assert client.put(SKU, headers=admin, json={**change,"price":201}).status_code == 409
    history = client.get(SKU+"/history",headers=admin).json()["items"]
    assert len(history)==1
    event = history[0]
    assert (event["old_price"],event["new_price"],event["actor_id"]) == (500,420,actor)
    assert event["reason"] == change["reason"] and event["created_at"]
    with factory.begin() as db:
        assert seed(db.connection())==0
        assert db.get(m.GoldShopItem,("theme",CODE)).price==420
        logged = db.scalars(sa.select(m.AdminAction).where(m.AdminAction.action=="gold_shop_changed")).all()
        assert len(logged)==1 and logged[0].actor_id==actor
        assert logged[0].before["price"]==500 and logged[0].after["reason"]==change["reason"]


def test_live_price_owned_archive_and_statistics(store):
    client, factory, (_,uid,other), (admin, first, second) = store
    assert purchase(client,first,500).json()["points_balance"]==2500
    assert client.put(SKU,headers=admin,json=edit(price=600)).is_success
    # Packaged themes have a fixed display order even when an older client sends an order field.
    listing = next(entry for entry in client.get(SHOP, headers=second).json()["themes"] if entry["id"] == CODE)
    assert listing["price"] == 600
    with factory() as db:
        default = next(entry for entry in defaults()
                       if entry["item_type"] == "theme" and entry["item_id"] == CODE)
        assert db.get(m.GoldShopItem, ("theme", CODE)).display_order == default["display_order"]
    assert purchase(client,second,500).json()["detail"]["code"]=="price_changed"
    assert purchase(client,second,1).status_code==409
    assert purchase(client,second,600).json()["points_balance"]==2400
    assert client.put(SKU,headers=admin,json=edit(price=50,version=2,for_sale=False)).is_success
    with factory.begin() as db:
        assert db.get(m.UserGameProfile,uid).points_balance == 2500
        assert db.scalar(sa.select(m.UserUnlockedItem.price_paid).where(m.UserUnlockedItem.user_id==uid)) == 500
        equip(db,uid,theme_id="classic")
        equip(db,uid,theme_id=CODE)
    archived = next(x for x in client.get(SHOP,headers=first).json()["themes"] if x["id"]==CODE)
    assert archived["owned"] and not archived["for_sale"] and archived["equipped"]
    report = client.get(ADMIN,headers=admin).json()["items"]
    row = next(x for x in report if x["item_id"]==CODE)
    assert row["owners"]==2 and row["revenue"]==1100 and row["updated_by"]
    assert client.put(SKU,headers=admin,json=edit(price=50,version=3,for_sale=True)).is_success
    assert purchase(client,first,50).status_code == 409


def test_disabled_free_and_sale_boundaries(store):
    client, factory, (_,uid,other), (admin, first, second) = store
    assert client.put(SKU,headers=admin,json=edit(for_sale=False)).is_success
    assert not any(r["id"]==CODE for r in client.get(SHOP,headers=first).json()["themes"])
    assert purchase(client,first,420).json()["detail"]["code"]=="not_for_sale"
    assert client.put(SKU,headers=admin,json=edit(version=2,price=0)).is_success
    assert purchase(client,first,0).json()["points_balance"]==3000
    assert purchase(client,first,0).status_code==409
    now = datetime.now(timezone.utc)
    vietnam = timezone(timedelta(hours=7))
    window = dict(sale_start=(now-timedelta(minutes=1)).astimezone(vietnam).isoformat(),
                  sale_end=(now+timedelta(minutes=5)).astimezone(vietnam).isoformat())
    assert client.put(SKU,headers=admin,json=edit(version=3,price=600,sale_price=633,**window)).status_code==422
    assert client.put(SKU,headers=admin,json=edit(version=3,price=600,sale_price=250,**window)).is_success
    with factory() as db:
        saved = db.get(m.GoldShopItem, ("theme", CODE))
        from app.services.gold_shop import utc
        assert utc(saved.sale_start) == now - timedelta(minutes=1)
        assert utc(saved.sale_end) == now + timedelta(minutes=5)
    assert purchase(client,second,600).status_code == 409
    assert purchase(client,second,250).json()["points_balance"]==2750
    from app.services.gold_shop import effective, utc
    with factory() as db:
        item=db.get(m.GoldShopItem,("theme",CODE))
        assert effective(item,utc(item.sale_start))==250
        assert effective(item,utc(item.sale_end))==600
        assert db.scalar(sa.select(sa.func.count()).select_from(m.PointTransaction)) == 1


def test_legacy_client_and_stale_discount_cannot_spend_at_new_price(store):
    client, factory, (_, uid, _), (admin, learner, _) = store
    now = datetime.now(timezone.utc)
    offer = edit(price=700, sale_price=200, sale_start=(now-timedelta(minutes=5)).isoformat(),
                 sale_end=(now+timedelta(minutes=5)).isoformat())
    assert client.put(SKU, headers=admin, json=offer).is_success
    listed = client.get(SHOP, headers=learner).json()["themes"]
    row = next(x for x in listed if x["id"] == CODE)
    assert (row["price"], row["base_price"]) == (200, 700)
    assert client.put(SKU, headers=admin, json=edit(version=2, price=700)).is_success
    request = {"item_type": "theme", "item_id": CODE}
    for extra in [{}, {"expected_price": row["price"]}]:
        result = client.post(SHOP + "/purchase", headers=learner, json={**request, **extra})
        assert result.status_code == 409 and result.json()["detail"]["code"] == "price_changed"
    with factory() as db:
        assert db.get(m.UserGameProfile, uid).points_balance == 3000
        assert db.scalar(sa.select(sa.func.count()).select_from(m.UserUnlockedItem)) == 0
    assert purchase(client, learner, 700).json()["points_balance"] == 2300


def test_parallel_purchase_and_admin_writes(store):
    client,factory,(_,uid,other),(admin,learner,_) = store
    barrier = Barrier(4)
    def order(_):
        barrier.wait(10)
        return purchase(client,learner,500).status_code
    with ThreadPoolExecutor(4) as pool:
        assert sorted(pool.map(order,range(4))) == [200,409,409,409]
    barrier = Barrier(2)
    def modify(n):
        barrier.wait(10)
        return client.put(SKU,headers=admin,json=edit(price=n)).status_code
    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(modify,[155,198])) == [200,409]
    with factory() as db:
        assert db.get(m.UserGameProfile,uid).points_balance==2500
        assert db.get(m.GoldShopItem,("theme",CODE)).revenue==500
        assert db.scalar(sa.select(sa.func.count()).select_from(m.GoldShopChange))==1
        assert db.scalar(sa.select(sa.func.count()).select_from(m.PointTransaction))==1


def test_upgrade_preserves_prior_purchases_and_repeated_seeding():
    path=Path(__file__).parents[1]/"alembic/versions/0053_gold_shop.py"
    spec=spec_from_file_location("catalog_upgrade",path)
    revision=module_from_spec(spec)
    spec.loader.exec_module(revision)
    engine=sa.create_engine("sqlite://")
    with engine.begin() as db, Operations.context(MigrationContext.configure(db)):
        db.exec_driver_sql("CREATE TABLE users(id INTEGER PRIMARY KEY)")
        db.exec_driver_sql("CREATE TABLE user_unlocked_items(item_type TEXT,item_id TEXT,price_paid INTEGER)")
        db.execute(sa.text("INSERT INTO user_unlocked_items VALUES ('theme',:code,87)"), {"code":CODE})
        revision.upgrade()
        items=m.GoldShopItem.__table__
        assert db.scalar(sa.select(sa.func.count()).select_from(items))==sum(map(len,SHOP_CATALOG.values()))
        assert db.scalar(sa.select(items.c.revenue).where(items.c.item_id==CODE))==87
        db.execute(items.update().where(items.c.item_id==CODE).values(price=177,for_sale=False))
        revision.upgrade()
        assert seed(db)==0
        assert db.execute(sa.select(items.c.price,items.c.for_sale).where(items.c.item_id==CODE)).one()==(177,False)
    engine.dispose()
