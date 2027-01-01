from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from threading import Barrier
from urllib.parse import parse_qsl, urlsplit
import hashlib
import hmac
import json

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import HTTPException

from app.api import payments
from app.core.config import settings
from app.models import database as m
from app.services import ai_billing as b, ai_packages as plans, payment_gateways as gateways
from test_ai_packages import fixture, create_plan, PACKAGE, chat


def offer(client, admin, code, price, tier=1, count=30, unit="day", version=2):
    if version == 2:
        create_plan(client, admin, code)
    body = {"offer": {"confirm": True, "reason": "test offer", "request_key": f"offer-{code}-{version}",
            "price_vnd": price, "term_count": count, "term_unit": unit, "display_name": code,
            "benefits": "More practice", "tier": tier}}
    path = f"{PACKAGE}/{code}/versions"
    result = client.post(path, json=body, headers=admin)
    assert result.status_code == 201, result.text
    assert client.post(path, json=body, headers=admin).json()["number"] == version
    result = client.post(f"{path}/{version}/activate", json={"confirm": True, "reason": "publish"}, headers=admin)
    assert result.status_code == 200, result.text


@pytest.fixture
def shop(fixture, monkeypatch):
    client, factory, clock, (actor, uid, other), (admin, user, _) = fixture
    client.app.include_router(payments.router)
    monkeypatch.setattr(settings, "payment_provider", "mock")
    monkeypatch.delenv("VNPAY_HASH_SECRET", raising=False)
    monkeypatch.delenv("PAYMENT_MOCK_SECRET", raising=False)
    monkeypatch.setattr(settings, "payment_orders_per_minute", 5)
    monkeypatch.setattr(settings, "payment_sandbox", True)
    monkeypatch.setattr(settings, "app_environment", "test")
    monkeypatch.setattr(settings, "subscription_grace_hours", 0)
    monkeypatch.setattr(b, "utc_now", lambda: clock[0])
    offer(client, admin, "basic", 50000)
    return fixture


def buy(factory, uid, key="order-key1", code="basic", version=2):
    with factory.begin() as db:
        from app.services.sales_records import publication
        return b.create_order(db, uid, code, version, key,
                              agreement={"accepted":True, "version":publication()["version"], "language":"vi"})


def notify(factory, code, state="paid"):
    with factory() as db:
        return gateways.gateway("mock").simulate(db.get(m.AiOrder, code), state)


def pay(factory, order, state="paid"):
    payload = notify(factory, order["code"], state)
    with factory.begin() as db:
        assert b.receive(db, "mock", payload) == "00"


def test_orders_ipn_refunds_and_permissions(shop):
    client, factory, clock, (actor, uid, other), (admin, user, stranger) = shop
    order = buy(factory, uid)
    assert order == buy(factory, uid, "order-key2")
    assert order["amount"] == 50000 and order["sandbox"]
    with factory() as db:
        with pytest.raises(TypeError):
            b.create_order(db, uid, "basic", 2, "test-price", amount=1)
        with pytest.raises(HTTPException) as exc:
            b.order_for(db, order["code"], other)
        assert exc.value.status_code == 404
    assert client.get(order["redirect"]).status_code == 200
    assert client.get("/api/payments/return?vnp_ResponseCode=00").status_code == 200
    signed = notify(factory, order["code"])
    route = "/api/payments/mock/ipn"
    assert client.post(route, data={**signed, "signature": "invalid"}).status_code == 400
    assert client.post(route, content=b"x=" + b"a"*9000).status_code == 413
    assert client.post(route, content=b"a=1&a=2").status_code == 400
    for key, value in (("amount", "100"), ("currency", "USD")):
        fields = {**signed, key: value}
        fields.pop("signature")
        fields["signature"] = gateways.digest(gateways.gateway("mock").key, gateways.canonical(fields))
        assert client.post(route, data=fields).json()["code"] == "04"
    with factory() as db:
        assert db.get(m.AiOrder, order["code"]).state == "pending"
        assert not db.scalar(sa.select(m.AiSubscription))
    assert client.post(route, data=signed).json()["code"] == "00"
    assert client.post(route, data=signed).json()["code"] == "02"
    assert client.post(order["redirect"], data={"action": "repeat"}).status_code == 200
    path = "/api/admin/ai/orders/" + order["code"] + "/refunds"
    payload = {"request_key": "refund-01", "reason": "test refund", "amount": 10000, "confirm": True}
    assert client.post(path, headers=user, json=payload).status_code == 403
    assert client.post(path, headers=admin, json={**payload, "confirm": False}).status_code == 422
    assert client.post(path, headers=admin, json={**payload, "reason": " "}).status_code == 422
    result = client.post(path, headers=admin, json=payload)
    assert result.status_code == 200, result.text
    assert result.json()["state"] == "succeeded"
    assert client.post(path, headers=admin, json=payload).json() == result.json()
    with factory() as db:
        assert db.get(m.AiOrder, order["code"]).state == "partially_refunded"
        assert plans.effective_policy(db, uid)[1].number == 2
        assert plans.effective_policy(db, other)[1].package_code == "default"
    assert client.post(path, headers=admin, json={**payload, "amount": 50000, "request_key": "refund-02"}).status_code == 409
    assert client.post(path, headers=admin, json={**payload, "amount": 40000, "request_key": "refund-03"}).status_code == 200
    with factory() as db:
        assert db.get(m.AiOrder, order["code"]).state == "refunded"
        assert plans.effective_policy(db, uid)[1].package_code == "default"
        assert db.scalar(sa.select(m.AiSubscription)).state == "revoked"
        assert db.scalar(sa.select(m.AdminAction).where(m.AdminAction.action == "ai_refund_result")).after["reason"]


def test_concurrent_create_and_duplicate_ipn(shop):
    client, factory, clock, (_, uid, _), _ = shop
    workers = settings.payment_orders_per_minute
    barrier = Barrier(workers)
    def create(n):
        barrier.wait()
        return buy(factory, uid, "order-key" + str(n))["code"]
    with ThreadPoolExecutor(workers) as pool:
        codes = list(pool.map(create, range(workers)))
    assert len(set(codes)) == 1
    payload = notify(factory, codes[0])
    def deliver(n):
        barrier.wait()
        with factory.begin() as db:
            return b.receive(db, "mock", payload)
    with ThreadPoolExecutor(workers) as pool:
        assert sorted(pool.map(deliver, range(workers))) == ["00"] + ["02"] * (workers - 1)
    with factory() as db:
        for model in (m.AiOrder, m.AiPayment, m.AiSubscription, m.AiPackageAssignment):
            assert db.scalar(sa.select(sa.func.count()).select_from(model)) == 1


def test_late_pending_fail_cancel_and_rate(shop):
    client, factory, clock, (_, uid, _), _ = shop
    order = buy(factory, uid)
    clock[0] += timedelta(days=1)
    with factory.begin() as db:
        b.tick(db)
    pay(factory, order)
    with factory() as db:
        row = db.get(m.AiOrder, order["code"])
        assert row.state == "expired" and row.review == "late_payment"
        assert not db.scalar(sa.select(m.AiSubscription))
    for state in ("failed", "cancelled", "expired"):
        order = buy(factory, uid, "test-key-" + state)
        assert client.post(order["redirect"], data={"action": state}).status_code == 200
        with factory() as db:
            assert db.get(m.AiOrder, order["code"]).state == state
    order = buy(factory, uid, "pending-last")
    with factory.begin() as db:
        b.cancel_order(db, uid, order["code"], confirm=True, reason="test")
    buy(factory, uid, "pending-next")
    with pytest.raises(HTTPException) as exc:
        buy(factory, uid, "too-many")
    assert exc.value.status_code == 429


def test_version_snapshot_renewal_upgrade_and_downgrade(shop):
    client, factory, clock, (_, uid, _), (admin, _, _) = shop
    original = buy(factory, uid)
    offer(client, admin, "basic", 60000, version=3)
    pay(factory, original)
    with factory() as db:
        assert db.get(m.AiOrder, original["code"]).amount == 50000
        assert plans.effective_policy(db, uid)[1].number == 2
    offer(client, admin, "premium", 90000, tier=2, count=10)
    start = clock[0]
    clock[0] += timedelta(days=5)
    renewed = buy(factory, uid, "renew-it", version=3)
    assert renewed["amount"] == 60000
    pay(factory, renewed)
    with factory() as db:
        sub = db.scalar(sa.select(m.AiSubscription).where(m.AiSubscription.order_code == renewed["code"]))
        assert sub.renewed_from and plans.utc(sub.ends_at) == start + timedelta(days=60)
    pay(factory, buy(factory, uid, "upgrade-it", "premium"))
    pay(factory, buy(factory, uid, "downgrade-it", version=3))
    for days, expected in [(5, ("premium", 2)), (15, ("basic", 2)), (40, ("basic", 3)), (100, ("default", 1))]:
        with factory() as db:
            row = plans.effective_policy(db, uid, start + timedelta(days=days))[1]
            assert (row.package_code, row.number) == expected


def test_free_month_grace_and_reminders(shop, monkeypatch):
    client, factory, clock, (_, uid, _), (admin, _, _) = shop
    monkeypatch.setattr(settings, "subscription_grace_hours", 5)
    offer(client, admin, "starter", 0, count=1, unit="month")
    clock[0] = clock[0].replace(year=2027, month=1, day=31)
    order = buy(factory, uid, code="starter")
    assert order["amount"] == 0 and not order["redirect"]
    end = clock[0].replace(month=2, day=28)
    with factory() as db:
        assert not db.scalar(sa.select(m.AiPayment))
        assert plans.utc(db.scalar(sa.select(m.AiSubscription)).ends_at) == end
    for days in [7, 7, 1, 1, 0]:
        with factory.begin() as db:
            b.tick(db, end - timedelta(days=days))
    with factory.begin() as db:
        assert db.scalar(sa.select(m.AiSubscription)).state == "grace"
        assert db.query(m.Notification).count() == 4
        assert plans.effective_policy(db, uid, end)[1].package_code == "starter"
        b.tick(db, end + timedelta(hours=5))
    with factory() as db:
        assert db.scalar(sa.select(m.AiSubscription)).state == "expired"
        assert plans.effective_policy(db, uid, end + timedelta(hours=5))[1].package_code == "default"


def test_archive_and_account_anonymization(shop, monkeypatch):
    client, factory, _, (_, uid, other), (_, user, _) = shop
    mine, theirs = buy(factory, uid), buy(factory, other)
    pay(factory, mine)
    pay(factory, theirs)
    monkeypatch.setattr(chat.chroma_service, "delete_user", lambda _: None)
    for path in ("/auth/me/export", "/auth/me/export/download"):
        result = client.get(path, headers=user)
        assert result.status_code == 200, result.text[:300]
        assert mine["code"] in result.text and theirs["code"] not in result.text
        assert "transaction_id" not in result.text
    assert client.delete("/auth/me", headers=user).status_code == 204
    with factory() as db:
        row = db.get(m.AiOrder, mine["code"])
        assert row.user_id is None and row.request_key is None and row.state == "paid"
        assert db.scalar(sa.select(m.AiSubscription).where(m.AiSubscription.order_code == row.code)).user_id is None
        assert db.query(m.AiPayment).count() == 2
        assert db.get(m.AiOrder, theirs["code"]).user_id == other


def test_migration_repeat_and_price_immutability(shop):
    _, factory, _, _, _ = shop
    path = Path(__file__).parents[1] / "alembic/versions/0050_ai_billing.py"
    spec = spec_from_file_location("billing", path)
    rev = module_from_spec(spec)
    spec.loader.exec_module(rev)
    assert rev.down_revision == "0049"
    with factory.kw["bind"].begin() as conn, Operations.context(MigrationContext.configure(conn)):
        rev.upgrade()
        rev.upgrade()
        with pytest.raises(sa.exc.IntegrityError):
            conn.exec_driver_sql("UPDATE ai_package_versions SET price_vnd=100 WHERE package_code='basic'")


def test_vnpay_sandbox_sample_and_replay(shop, monkeypatch, caplog):
    client, factory, _, (_, uid, _), _ = shop
    monkeypatch.setattr(settings, "payment_provider", "vnpay")
    with pytest.raises(gateways.GatewayUnavailable):
        gateways.gateway("vnpay")
    secret = "fake-sandbox-signing-value"
    monkeypatch.setenv("VNPAY_HASH_SECRET", secret)
    monkeypatch.setattr(settings, "vnpay_tmn_code", "CTTVNP01")
    monkeypatch.setattr(settings, "vnpay_return_url", "https://example.org/api/payments/return")
    monkeypatch.setattr(settings, "vnpay_server_ip", "127.0.0.1")
    order = buy(factory, uid)
    url = urlsplit(order["redirect"])
    assert url.hostname == "sandbox.vnpayment.vn"
    canonical, signature = url.query.rsplit("&vnp_SecureHash=", 1)
    assert hmac.compare_digest(signature, hmac.new(secret.encode(), canonical.encode(), hashlib.sha512).hexdigest())
    assert dict(parse_qsl(canonical))["vnp_Amount"] == "5000000"
    # VNPAY 2.1.0 IPN example, with the test merchant, amount and our local order reference.
    wire = ("vnp_Amount=5000000&vnp_BankCode=NCB&vnp_BankTxnNo=VNP14226112&vnp_CardType=ATM"
            "&vnp_OrderInfo=Thanh+toan+don+hang+thoi+gian%3A+2023-12-07+17%3A00%3A44"
            "&vnp_PayDate=20231207170112&vnp_ResponseCode=00&vnp_TmnCode=CTTVNP01&vnp_TransactionNo=14226112"
            "&vnp_TransactionStatus=00&vnp_TxnRef=" + order["code"])
    signature = hmac.new(secret.encode(), wire.encode(), hashlib.sha512).hexdigest()
    query = wire + "&vnp_SecureHash=" + signature
    ipn = "/api/payments/vnpay/ipn?"
    assert client.get(ipn + query.replace("5000000", "5000100")).json()["RspCode"] == "97"
    assert client.get(ipn + query + "&vnp_Amount=5000000").json()["RspCode"] == "97"
    response = client.get("/api/payments/return?" + query, headers={"Accept-Language": "en"})
    assert response.status_code == 200 and b.TEXT["en"]["status_pending"] in response.text
    assert signature not in response.text and secret not in response.text
    with factory() as db:
        assert db.get(m.AiOrder, order["code"]).state == "pending"
    for expected in ["00", "02"]:
        result = client.get(ipn + query)
        assert result.json()["RspCode"] == expected
        assert secret not in result.text and signature not in result.text
    with factory() as db:
        payment = db.query(m.AiPayment).one()
        assert payment.amount == 50000 and payment.signature_valid
        assert "NCB" not in json.dumps(payment.summary)
        assert secret not in str(payment.summary) and signature not in str(payment.summary)
        assert db.query(m.AiSubscription).count() == 1
    assert b.TEXT["vi"]["status_paid"] in client.get("/api/payments/return?" + query).text
    assert secret not in caplog.text
    monkeypatch.setattr(settings, "payment_sandbox", False)
    with pytest.raises(gateways.GatewayUnavailable):
        gateways.gateway("vnpay")


def test_offer_validation_and_atomic_rollback(shop, monkeypatch):
    client, factory, _, (_, uid, _), (admin, user, _) = shop
    path = f"{PACKAGE}/basic/versions"
    values = {"price_vnd": 20000, "term_unit": "month", "term_count": 1, "tier": 1,
              "display_name": "Example", "benefits": "Access", "confirm": True,
              "reason": "updated pricing", "request_key": "new-offer-003"}
    for bad in ({"price_vnd": 1.2}, {"term_count": 0}, {"confirm": False}, {"reason": "  "}, {"price_vnd": -10}):
        assert client.post(path, headers=admin, json={"offer": {**values, **bad}}).status_code == 422
    assert client.post(path, headers=user, json={"offer": values}).status_code == 403
    assert client.post(path, headers=admin, json={"offer": values}).status_code == 201
    assert client.post(path + "/3/activate", headers=admin, json={"confirm": True}).status_code == 422
    order = buy(factory, uid)
    fields = notify(factory, order["code"])
    def failed(*args):
        raise RuntimeError("test notification failure")
    with monkeypatch.context() as context:
        context.setattr(b, "notice", failed)
        with pytest.raises(RuntimeError), factory.begin() as db:
            b.receive(db, "mock", fields)
    with factory() as db:
        assert db.get(m.AiOrder, order["code"]).state == "pending"
        assert not db.query(m.AiPayment).count() and not db.query(m.AiPackageAssignment).count()
    pay(factory, order)


def test_i18n_and_no_provider_secret_leak(shop, monkeypatch, caplog):
    assert set(b.TEXT["vi"]) == set(b.TEXT["en"])
    assert all(msg.strip() for lang in b.TEXT.values() for msg in lang.values())
    client, factory, _, (_, uid, _), _ = shop
    secret = "fixture-only-mock-value"
    monkeypatch.setenv("PAYMENT_MOCK_SECRET", secret)
    order = buy(factory, uid)
    assert secret not in str(order)
    assert secret not in client.get(order["redirect"]).text
    fields = notify(factory, order["code"])
    fields["signature"] = secret
    response = client.post("/api/payments/mock/ipn", data=fields)
    assert secret not in response.text and secret not in caplog.text
    with factory() as db:
        assert not db.scalar(sa.select(m.AiPayment))
        assert all(secret not in row.kind for row in db.scalars(sa.select(m.AiOrderEvent)))
    monkeypatch.setattr(settings, "app_environment", "production")
    with pytest.raises(gateways.GatewayUnavailable):
        gateways.gateway("mock")


def test_two_refunds_cannot_debit_twice(shop, monkeypatch):
    _, factory, _, (actor, uid, _), _ = shop
    order = buy(factory, uid)
    pay(factory, order)
    barrier = Barrier(2)
    sent = []
    def fake(self, order, transaction, refund):
        sent.append(refund.id)
        return "succeeded"
    monkeypatch.setattr(gateways.MockGateway, "refund", fake)

    def refund(n):
        barrier.wait(timeout=10)
        with factory() as db:
            try:
                return b.refund_order(db, actor, order["code"], 50000, "duplicate test", True, "same-refund")
            except HTTPException as exc:
                pytest.fail(str(exc.status_code))

    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(refund, range(2)))
    assert len(sent) == 1
    assert {result["id"] for result in results} == set(sent)
    with factory() as db:
        assert db.query(m.AiRefund).count() == 1
        assert db.get(m.AiOrder, order["code"]).state == "refunded"


def test_uncertain_refund_never_retried(shop, monkeypatch):
    _, factory, _, (actor, uid, _), _ = shop
    order = buy(factory, uid)
    pay(factory, order)
    calls = []
    def unavailable(*args):
        calls.append(1)
        raise gateways.GatewayUnavailable()
    monkeypatch.setattr(gateways.MockGateway, "refund", unavailable)
    for _ in range(2):
        with factory() as db:
            assert b.refund_order(db, actor, order["code"], 50000, "timeout", True, "refund-uncertain")["state"] == "review"
    with factory() as db:
        with pytest.raises(HTTPException):
            b.refund_order(db, actor, order["code"], 1, "retry", True, "another-key")
        assert db.scalar(sa.select(m.AiSubscription)).state == "active"
    assert calls == [1]


def test_migrate_legacy_grant_and_create_missing_tables():
    spec = spec_from_file_location("billing", Path(__file__).parents[1] / "alembic/versions/0050_ai_billing.py")
    revision = module_from_spec(spec)
    spec.loader.exec_module(revision)
    engine = sa.create_engine("sqlite://")
    with engine.begin() as conn, Operations.context(MigrationContext.configure(conn)):
        for stmt in (
            "CREATE TABLE users (id INTEGER PRIMARY KEY)",
            "CREATE TABLE ai_package_versions (package_code TEXT, number INTEGER, PRIMARY KEY(package_code,number))",
            "CREATE TABLE ai_package_assignments (id INTEGER PRIMARY KEY, user_id INTEGER, package_code TEXT,"
            " pinned_version INTEGER, starts_at DATETIME, ends_at DATETIME)",
            "INSERT INTO users VALUES(7)",
            "INSERT INTO ai_package_versions VALUES('legacy',1)",
            "INSERT INTO ai_package_assignments VALUES(14,7,'legacy',NULL,'2020-01-01',NULL)",
        ):
            conn.exec_driver_sql(stmt)
        revision.upgrade()
        revision.upgrade()
        assert conn.exec_driver_sql("SELECT source,assignment_id,state FROM ai_subscriptions").all() == [("admin",14,"active")]
        assert conn.exec_driver_sql("SELECT price_vnd,for_sale FROM ai_package_versions").one() == (0,0)
        assert {"ai_orders","ai_order_events","ai_subscriptions","ai_refunds","ai_payments","ai_order_requests"} <= set(sa.inspect(conn).get_table_names())
        assert "uq_ai_pending_plan" in {i["name"] for i in sa.inspect(conn).get_indexes("ai_orders")}


def test_vnpay_signed_query_and_refund_responses(shop, monkeypatch):
    _, factory, _, (_, uid, _), _ = shop
    secret = "sandbox-only-fake-provider-key"
    monkeypatch.setattr(settings, "payment_provider", "vnpay")
    monkeypatch.setenv("VNPAY_HASH_SECRET", secret)
    monkeypatch.setattr(settings, "vnpay_tmn_code", "TEST0001")
    monkeypatch.setattr(settings, "vnpay_return_url", "https://example.org/api/payments/return")
    monkeypatch.setattr(settings, "vnpay_server_ip", "127.0.0.1")
    order = buy(factory, uid)
    adapter = gateways.gateway("vnpay")
    def signature(parts):
        return hmac.new(secret.encode(), "|".join(parts).encode(), hashlib.sha512).hexdigest()
    def reply(client, url, json):
        assert url == "https://sandbox.vnpayment.vn/merchant_webapi/api/transaction"
        assert secret not in str(json)
        keys = "RequestId Version Command TmnCode "
        query = json["vnp_Command"] == "querydr"
        keys += "TxnRef " if query else "TransactionType TxnRef Amount TransactionNo "
        keys += "TransactionDate " + ("" if query else "CreateBy ") + "CreateDate IpAddr OrderInfo"
        assert json["vnp_SecureHash"] == signature([json["vnp_" + key] for key in keys.split()])
        names = "ResponseId Command ResponseCode Message TmnCode TxnRef Amount BankCode PayDate TransactionNo TransactionType TransactionStatus OrderInfo"
        parts = ["fixture", json["vnp_Command"], "00", "Success", "TEST0001", order["code"],
                 "5000000" if query else "1000000", "NCB", "20261224100000", "123456",
                 "01" if query else "03", "00", json["vnp_OrderInfo"]]
        result = {"vnp_" + key: value for key, value in zip(names.split(), parts)}
        result["vnp_SecureHash"] = signature(parts + (["",""] if query else []))
        return gateways.httpx.Response(200, json=result, request=gateways.httpx.Request("POST", url))
    monkeypatch.setattr(gateways.httpx.Client, "post", reply)
    with factory() as db:
        row = db.get(m.AiOrder, order["code"])
        assert adapter.query(row) == "00"
        assert adapter.refund(row, "123456", m.AiRefund(id="A"*32, amount=10000)) == "succeeded"
        assert row.state == "pending"


def test_grace_replaced_by_short_plan_and_purchased_version_survives_retirement(shop, monkeypatch):
    client, factory, clock, (_, uid, _), (admin, _, _) = shop
    monkeypatch.setattr(settings, "subscription_grace_hours", 168)
    offer(client, admin, "short", 10000, count=1)
    first = buy(factory, uid)
    pay(factory, first)
    path = f"{PACKAGE}/basic/versions/2/retire"
    assert client.post(path, headers=admin, json={"confirm": True}).status_code == 422
    result = client.post(path, headers=admin, json={"confirm": True, "reason": "end sale"})
    assert result.status_code == 200, result.text
    with factory() as db:
        assert plans.effective_policy(db, uid)[1].package_code == "basic"
    with pytest.raises(HTTPException):
        buy(factory, uid, "fresh-basic")
    clock[0] += timedelta(days=31)
    monkeypatch.setattr(settings, "subscription_grace_hours", 0)
    pay(factory, buy(factory, uid, "short-order", "short"))
    with factory() as db:
        assert plans.effective_policy(db, uid)[1].package_code == "short"
        assert plans.effective_policy(db, uid, clock[0]+timedelta(days=1))[1].package_code == "default"


def test_confirmed_order_cancel_and_manual_grant(shop):
    client, factory, clock, (_, uid, another), (admin, _, _) = shop
    order = buy(factory, uid)
    with factory() as db:
        with pytest.raises(HTTPException):
            b.cancel_order(db, uid, order["code"], confirm=False, reason="mistake")
    with factory() as db:
        with pytest.raises(HTTPException):
            b.cancel_order(db, another, order["code"], confirm=True, reason="mistake")
    with factory.begin() as db:
        b.cancel_order(db, uid, order["code"], confirm=True, reason="changed mind")
    pay(factory, order)
    response = client.post("/api/admin/ai/package-assignments", headers=admin,
                           json={"confirm": True, "reason": "manual grant", "package_code": "basic",
                                 "user_ids": [uid], "pinned_version": 2})
    assert response.status_code == 200, response.text
    with factory() as db:
        row = db.get(m.AiOrder, order["code"])
        assert row.state == "cancelled" and row.review
        sub = db.scalar(sa.select(m.AiSubscription))
        assert sub.source == "admin" and sub.order_code is None
        assert db.query(m.AiSubscription).count() == 1
        assert db.query(m.AiOrder).count() == 1


def test_mock_reconciliation_is_read_only_and_environment_scoped(shop, monkeypatch):
    from app.services import payment_operations as ops
    client, factory, clock, (_, uid, _), (_, user, _) = shop
    first = buy(factory, uid)
    pay(factory, first)
    now = clock[0] + timedelta(days=1)
    ops.reconcile(factory, now)
    with factory() as db:
        assert db.get(m.PaymentCheck, first["code"]).outcome == "paid"
        assert db.query(m.AiSubscription).count() == 1
        monkeypatch.setattr(settings, "payment_mode", "live")
        assert ops.report(db, 20, 0)["items"] == []
        with pytest.raises(HTTPException):
            b.order_for(db, first["code"], uid)
