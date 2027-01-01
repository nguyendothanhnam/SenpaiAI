from datetime import timedelta
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier
from uuid import uuid4

from sqlalchemy import select

from app.core.config import settings
from app.models import database as m
from app.services import payment_controls as controls
from test_ai_billing import fixture, shop, PACKAGE, pay, buy
from test_payment_api import ORDERS, PURCHASE, PUBLIC

PRICE = PACKAGE + "/basic/pricing"
CONTROL = "/api/admin/ai/payments/controls"


def publication(**overrides):
    return dict({"source": 2, "kind": "trial", "users": 0, "price_vnd": 2000,
                 "days": 30, "confirm": True, "reason": "QA rollout", "request_id": str(uuid4())}, **overrides)


def test_publish_snapshot_and_replay(shop):
    client, factory, _, (_, uid, _), (admin, user, _) = shop
    order = buy(factory, uid)
    pay(factory, order)
    assert client.get(PRICE, headers=user).status_code in (401, 403)
    preview = client.get(PRICE, headers=admin).json()
    assert preview["users"] == 1 and preview["pending"] == 0
    assert client.post(PRICE, headers=admin, json=publication(users=0)).status_code == 409
    body = publication(users=1)
    assert client.post(PRICE, headers=user, json=body).status_code in (401, 403)
    assert client.post(PRICE, headers=admin, json=publication(price_vnd=999)).status_code == 422
    assert client.post(PRICE, headers=admin, json=publication(confirm=False)).status_code == 422
    barrier = Barrier(2)

    def publish(_):
        barrier.wait()
        return client.post(PRICE, headers=admin, json=body)

    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(publish, range(2)))
    for result in results:
        assert result.status_code == 200, result.text
        assert result.json()["number"] == 3 and result.json()["trial_price"]
    catalog = client.get(PUBLIC + "/packages", headers=user).json()
    assert catalog["items"][0]["price_vnd"] == 2000
    assert client.get(PUBLIC + "/subscription", headers=user).json()["current"]["price_vnd"] == 50000
    assert client.post(ORDERS, headers=user, json=PURCHASE).status_code == 409
    with factory() as db:
        first, second = [db.get(m.AiPackageVersion, ("basic", n)) for n in (2, 3)]
        assert first.state == "retired" and first.price_vnd == 50000
        assert first.published_policy == second.published_policy
        assert db.get(m.AiOrder, order["code"]).amount == 50000
        assert db.query(m.AdminAction).filter_by(action="ai_version_activated").count() >= 2


def test_short_expiry_and_official_switch(shop):
    client, factory, clock, (_, uid, _), (admin, user, _) = shop
    result = client.post(PRICE, headers=admin, json=publication(days=1))
    assert result.status_code == 200, result.text
    order = buy(factory, uid, version=3)
    assert order["amount"] == 2000
    data = publication(source=3, price_vnd=49000, kind="official")
    assert client.post(PRICE, headers=admin, json=data).status_code == 409
    pay(factory, order)
    with factory() as db:
        sub = db.scalar(select(m.AiSubscription).where(m.AiSubscription.order_code == order["code"]))
        assert sub.ends_at - sub.starts_at == timedelta(days=1)
        clock[0] += timedelta(days=1, minutes=1)
    assert client.get(PUBLIC + "/subscription", headers=user).json()["current"]["version"] != 3
    reply = client.post(PRICE, headers=admin, json=data)
    assert reply.status_code == 200, reply.text
    assert not reply.json()["trial_price"] and reply.json()["number"] == 4
    assert client.get(PUBLIC + "/packages", headers=user).json()["items"][0]["price_vnd"] == 49000


def test_membership_live_changes_and_audit(shop, monkeypatch):
    client, factory, _, (_, uid, _), (admin, user, _) = shop
    monkeypatch.setattr(controls, "mode", lambda: "live")
    monkeypatch.setattr(settings, "payment_live_trial", False)
    with factory() as db:
        account = db.get(m.User, uid)
        names = [account.email, account.username]
    for name in names:
        response = client.post(CONTROL + "/lookup", headers=admin, json={"account": name})
        assert response.status_code == 200 and response.json()["id"] == uid
        assert "email" not in response.json()
    assert client.post(CONTROL + "/lookup", headers=user, json={"account": names[0]}).status_code in (401,403)
    for revision, ids in enumerate(([uid], [])):
        if not revision:
            assert client.post(ORDERS, headers=user, json=PURCHASE).status_code == 403
        payload = {"provider": controls.provider_id(), "version": revision, "paused": False,
                   "allowed": ids, "confirm": True, "request_id": str(uuid4()), "reason": "QA testers"}
        assert client.put(CONTROL, headers=admin, json=payload).status_code == 200
        plan = client.get(PUBLIC + "/packages", headers=user).json()["items"][0]
        assert plan["checkout_allowed"] == bool(ids)
    assert client.post(ORDERS, headers=user, json=PURCHASE).status_code == 403
    with factory() as db:
        assert db.query(m.AdminAction).filter_by(action="ai_payment_controls_changed").count() == 2


def test_stale_publication_and_conflicting_retry(shop):
    client, _, _, _, (admin, _, _) = shop
    body = publication(days=1)
    assert client.post(PRICE, headers=admin, json=body).status_code == 200
    assert client.post(PRICE, headers=admin, json={**body, "days": 2}).status_code == 409
    assert client.post(PRICE, headers=admin, json=publication()).status_code == 409
    assert client.get(PRICE, headers=admin).json()["source"] == 3
    assert client.post(PRICE, headers=admin, json=publication(source=3, kind="official", days=1)).status_code == 422
    assert client.post(PRICE, headers=admin, json=publication(source=3, reason=" ")).status_code == 422
    for invalid in (0, -1, True, 999.99, 50_000_001):
        assert client.post(PRICE, headers=admin, json=publication(source=3, price_vnd=invalid)).status_code == 422
    assert client.get(PRICE, headers=admin).json()["source"] == 3
