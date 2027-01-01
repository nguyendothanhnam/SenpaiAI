"""Phase B black-box API checks, with real authentication and isolated databases."""
import csv
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from importlib.util import module_from_spec, spec_from_file_location
from io import StringIO
from pathlib import Path
from threading import Barrier

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations

from app.core.config import settings
from app.services import sales_records
from app.models import database as m
from app.services import ai_billing as b, ai_packages as plans
from test_ai_billing import fixture, shop, buy, offer, pay

PUBLIC = "/api/payments"
ORDERS = PUBLIC + "/orders"
ADMIN = "/api/admin/ai/orders"
AGREED = {"accepted":True, "version":sales_records.publication()["version"], "language":"vi"}
PURCHASE = {"agreement": AGREED,"package_code": "basic", "version": 2, "request_key": "purchase-test-01"}
CANCEL = {"confirm": True, "reason": "changed mind"}


def post_order(client, user, **extra):
    response = client.post(ORDERS, headers=user, json={**PURCHASE, **extra})
    assert response.status_code == 201, response.text
    assert response.headers["cache-control"] == "no-store"
    return response.json()


def test_catalog_checkout_current_and_pinned_snapshot(shop):
    client, factory, clock, (_, uid, other), (admin, user, stranger) = shop
    assert client.get(PUBLIC + "/packages").status_code in (401, 403)
    assert client.get(PUBLIC + "/subscription").status_code in (401, 403)
    response = client.get(PUBLIC + "/packages", headers=user)
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["sandbox"] and len(data["items"]) == 1
    plan = data["items"][0]
    assert plan["price_vnd"] == 50000 and plan["version"] == 2
    assert plan["term_count"] == 30 and plan["term_unit"] == "day" and plan["benefits"]
    for field in ("configuration", "model", "notes", "request_key", "offer_key", "created_by"):
        assert field not in response.text
    for changes in ({"user_id": other}, {"price_vnd": 0}, {"amount": 1}, {"term_count": 900},
                    {"provider": "free"}, {"version": True}, {"sandbox": False}, {"version": 0}):
        assert client.post(ORDERS, headers=user, json={**PURCHASE, **changes}).status_code == 422
    assert client.post(ORDERS, headers=user, json={**PURCHASE, "version": 1}).status_code == 409
    assert client.post(ORDERS, headers=user, json={"package_code":"basic", "version":2}).status_code == 422
    assert client.post(ORDERS, headers=admin, json=PURCHASE).status_code in (401, 403)
    order = post_order(client, user)
    assert order["sandbox"] and order["amount"] == 50000 and order["currency"] == "VND"
    assert post_order(client, user) == order
    checkout_page = client.get(order["redirect"])
    assert checkout_page.status_code == 200
    assert "senpaiai://" not in checkout_page.text
    assert client.post("/api/payments/mock/" + order["code"], data={"action":"paid"}).status_code == 404
    assert client.get(ORDERS + "/" + order["code"], headers=user).json()["state"] == "pending"
    assert client.get(PUBLIC + "/subscription", headers=user).json()["current"]["source"] == "default"
    pay(factory, order)
    offer(client, admin, "basic", 88000, version=3)
    assert client.get(PUBLIC + "/packages", headers=user).json()["items"][0]["price_vnd"] == 88000
    membership = client.get(PUBLIC + "/subscription", headers=user).json()
    assert membership["current"]["version"] == 2 and membership["current"]["price_vnd"] == 50000
    assert membership["current"]["state"] == "active" and membership["current"]["ends_at"]
    assert membership["auto_renew"] is False
    original = client.get(ORDERS + "/" + order["code"], headers=user).json()
    assert original["state"] == "paid" and original["amount"] == 50000
    assert original["subscription"]["order_code"] == order["code"]
    assert client.post(ORDERS + "/" + order["code"] + "/cancel", headers=user, json=CANCEL).status_code == 409
    assert client.post(ORDERS, headers=user, json={**PURCHASE, "version": 3}).status_code == 409
    renewed = post_order(client, user, version=3, request_key="renew-new")
    pay(factory, renewed)
    assert client.get(PUBLIC + "/subscription", headers=user).json()["upcoming"][0]["version"] == 3
    assert client.get(PUBLIC + "/subscription", headers=stranger).json()["current"]["source"] == "default"
    clock[0] += timedelta(days=61)
    assert client.get(PUBLIC + "/subscription", headers=user).json()["current"]["source"] == "default"


def test_mobile_return_only_identifies_order(shop):
    client, _, _, _, (_, user, stranger) = shop
    order = post_order(client, user)
    code = order["code"]
    result = client.post(order["redirect"], data={"action": "paid"})
    assert result.status_code == 200
    assert f'href="senpaiai://payments?order={code}"' in result.text
    assert order["redirect"].split(".")[-1] not in result.text
    assert client.get(ORDERS + "/" + code, headers=stranger).status_code == 404
    assert client.get(ORDERS + "/" + code, headers=user).json()["state"] == "paid"


def test_order_isolation_cancel_and_timeout(shop):
    client, factory, clock, (_, uid, other), (admin, user, stranger) = shop
    mine = post_order(client, user)
    other_order = post_order(client, stranger)
    assert mine["code"] != other_order["code"]
    url = ORDERS + "/" + mine["code"]
    assert client.get(url, headers=stranger).status_code == 404
    assert client.post(url + "/cancel", headers=stranger, json=CANCEL).status_code == 404
    assert client.get(ORDERS, headers=stranger).json()["items"][0]["code"] == other_order["code"]
    assert client.get(ORDERS, headers=user, params={"user_id":other}).json()["items"][0]["code"] == mine["code"]
    for body in ({"reason":"test"}, {"reason":"", "confirm":True}, {**CANCEL, "confirm":False}):
        assert client.post(url + "/cancel", headers=user, json=body).status_code == 422
    for _ in range(2):
        response = client.post(url + "/cancel", headers=user, json=CANCEL)
        assert response.status_code == 200 and response.json()["state"] == "cancelled"
    with factory() as db:
        assert db.query(m.AiOrderEvent).filter_by(order_code=mine["code"], kind="user_cancel").count() == 1
    order = post_order(client, user, request_key="order-another")
    clock[0] += timedelta(days=1)
    assert client.get(ORDERS + "/" + order["code"], headers=user).json()["state"] == "expired"
    response = client.get(ORDERS + "?limit=1", headers=user).json()
    assert response["has_more"]
    first = response["items"][0]["code"]
    assert client.get(ORDERS + "?limit=1&offset=1", headers=user).json()["items"][0]["code"] != first
    assert client.get(ORDERS + "?limit=101", headers=user).status_code == 422


def test_admin_permissions_filters_review_and_sanitized_details(shop):
    client, factory, clock, (_, uid, other), (admin, user, stranger) = shop
    item = post_order(client, user)
    pay(factory, item)
    late = post_order(client, stranger)
    clock[0] += timedelta(days=1)
    pay(factory, late)
    with factory.begin() as db:
        txn = db.scalar(sa.select(m.AiPayment).where(m.AiPayment.order_code == item["code"]))
        txn.summary = {"raw":"DO_NOT_ECHO", "secret":"NEVER_RETURN", "card":"TEST_ONLY"}
    for suffix in ("", "/review", "/revenue", "/export.csv", "/" + item["code"]):
        assert client.get(ADMIN + suffix, headers=user).status_code == 403
        assert client.get(ADMIN + suffix).status_code in (401,403)
    selected = client.get(ADMIN, headers=admin, params={"user_id":uid, "state":"paid", "provider":"mock",
        "package_code":"basic", "min_amount":50000, "max_amount":50000, "limit":1})
    assert selected.status_code == 200, selected.text
    assert [r["code"] for r in selected.json()["items"]] == [item["code"]]
    for query in ("min_amount=50001", "max_amount=49999", "provider=vnpay", "package_code=hidden"):
        assert not client.get(ADMIN + "?" + query, headers=admin).json()["items"]
    for query in ("min_amount=2&max_amount=1", "state=bogus", "limit=0", "end=2025-01-01&start=2025-02-01"):
        assert client.get(ADMIN + "?" + query, headers=admin).status_code == 422
    assert client.get(ADMIN + "?limit=1", headers=admin).json()["has_more"]
    assert client.get(ADMIN + "/review", headers=admin).json()["items"][0]["code"] == late["code"]
    response = client.get(ADMIN + "/" + item["code"] + "?event_limit=1", headers=admin)
    assert response.status_code == 200 and response.json()["has_more_events"]
    assert response.json()["events"][0]["kind"] == "created"
    history = client.get(ADMIN + "/" + item["code"], headers=admin)
    assert any(event["after"] == "paid" for event in history.json()["events"])
    assert history.json()["payments"][0]["signature_valid"]
    own = client.get(ORDERS + "/" + item["code"], headers=user)
    assert "events" not in own.json() and "payments" not in own.json()
    for secret in ("DO_NOT_ECHO","NEVER_RETURN","transaction_id","request_key","signature=","@","hash_secret"):
        assert secret not in history.text and secret not in own.text
    assert client.get(ADMIN + "/" + "f"*32, headers=admin).status_code == 404


def test_revenue_settlement_day_csv_and_review(shop, monkeypatch):
    client, factory, clock, (_, uid, other), (admin, user, stranger) = shop
    monkeypatch.setattr(settings, "app_timezone", "Asia/Ho_Chi_Minh")
    clock[0] = clock[0].replace(hour=16, minute=59)
    day = clock[0].date()
    order = buy(factory, uid)
    pay(factory, order)
    offer(client, admin, "extra", 30000)
    second = buy(factory, other, code="extra")
    pay(factory, second)
    clock[0] += timedelta(minutes=2)
    path = ADMIN + "/" + order["code"] + "/refunds"
    for i, amount in enumerate((12000, 3000)):
        payload = {"confirm":True, "reason":"DO_NOT_EXPORT", "request_key":"refund-key"+str(i), "amount":amount}
        response = client.post(path, headers=admin, json=payload)
        assert response.status_code == 200, response.text
    report = client.get(ADMIN + "/revenue", headers=admin)
    assert report.status_code == 200, report.text
    values = report.json()
    assert values["totals"] == {"gross":80000, "net":65000, "refunded":15000, "charges":2, "refunds":2}
    assert len(values["by_package"]) == 2 and len(values["by_day"]) == 2
    assert values["by_day"][0]["day"] == day.isoformat()
    end = (day + timedelta(days=1)).isoformat()
    report = client.get(ADMIN + "/revenue", headers=admin, params={"start":end, "end":end, "package_code":"basic"})
    assert report.json()["totals"]["net"] == -15000
    assert client.get(ADMIN + "/revenue?start=2010-01-01&end=2025-01-01", headers=admin).status_code == 422
    result = client.get(ADMIN + "/export.csv?package_code=basic", headers=admin)
    assert result.status_code == 200 and result.headers["content-type"].startswith("text/csv")
    assert result.headers["cache-control"] == "no-store" and "attachment" in result.headers["content-disposition"]
    assert "DO_NOT_EXPORT" not in result.text and "@" not in result.text
    assert second["code"] not in result.text and order["code"] in result.text
    lines = list(csv.DictReader(StringIO(result.content.decode("utf-8-sig"))))
    assert len(lines) == 1 and lines[0]["refunded_vnd"] == "15000"
    assert "user_id" not in lines[0] and "email" not in lines[0]
    with factory.begin() as db:
        db.get(m.AiOrder, order["code"]).review = "=1+1"
    payload = client.get(ADMIN + "/export.csv", headers=admin).text
    assert "'=1+1" in payload


def test_http_concurrent_order_creation(shop):
    client, factory, _, (_, uid, _), (_, user, _) = shop
    barrier = Barrier(4)
    def submit(i):
        barrier.wait(timeout=10)
        return post_order(client, user, request_key="request-key"+str(i))["code"]
    with ThreadPoolExecutor(4) as pool:
        assert len(set(pool.map(submit, range(4)))) == 1
    with factory() as db:
        assert db.query(m.AiOrder).count() == 1
        assert db.query(m.AiOrderRequest).count() == 4


def test_cancellation_racing_signed_payment_never_grants_cancelled_order(shop):
    client, factory, _, (_, uid, _), (admin, user, _) = shop
    order = post_order(client, user)
    code = order["code"]
    barrier = Barrier(2)

    def cancel():
        barrier.wait(timeout=10)
        return client.post(ORDERS + "/" + code + "/cancel", json=CANCEL, headers=user).status_code

    def capture():
        barrier.wait(timeout=10)
        pay(factory, order)

    with ThreadPoolExecutor(2) as pool:
        cancel_result = pool.submit(cancel)
        payment = pool.submit(capture)
        payment.result()
        status = cancel_result.result()
    with factory() as db:
        row = db.get(m.AiOrder, code)
        assert db.query(m.AiPayment).count() == 1
        subscriptions = db.query(m.AiSubscription).count()
        if status == 200:
            assert row.state == "cancelled" and row.review and subscriptions == 0
            assert client.get(ADMIN + "/review", headers=admin).json()["items"][0]["code"] == code
        else:
            assert status == 409 and row.state == "paid" and subscriptions == 1



def test_settlement_migration_replays_old_events_twice():
    path = Path(__file__).parents[1] / "alembic/versions/0051_refund_settlement.py"
    spec = spec_from_file_location("settlement", path)
    rev = module_from_spec(spec)
    spec.loader.exec_module(rev)
    assert (rev.revision, rev.down_revision) == ("0051", "0050")
    engine = sa.create_engine("sqlite://")
    with engine.begin() as conn, Operations.context(MigrationContext.configure(conn)):
        conn.exec_driver_sql("CREATE TABLE ai_refunds (id TEXT PRIMARY KEY,order_code TEXT,state TEXT,created_at DATETIME)")
        conn.exec_driver_sql("CREATE TABLE ai_order_events (id INTEGER PRIMARY KEY, order_code TEXT,kind TEXT,created_at DATETIME)")
        conn.exec_driver_sql("INSERT INTO ai_refunds VALUES ('abc','order','succeeded','2026-01-31'),('def','order','succeeded','2026-03-12'),('other','order','failed','2026-02-10'),('missing','unknown','succeeded','2026-04-10')")
        conn.exec_driver_sql("INSERT INTO ai_order_events VALUES (1,'order','refund_settled','2026-02-01'),(2,'order','refund_settled','2026-03-15')")
        rev.upgrade()
        rev.upgrade()
        assert conn.exec_driver_sql("SELECT id,settled_at FROM ai_refunds ORDER BY id").all() == [
            ("abc","2026-02-01"),("def","2026-03-15"),("missing",None),("other",None)]


def test_undated_legacy_refund_is_reviewed_not_guessed(shop):
    client, factory, _, (actor, uid, _), (admin, user, _) = shop
    order = buy(factory, uid)
    pay(factory, order)
    payload = {"confirm": True, "reason": "older refund", "amount": 10000, "request_key": "legacy-test-refund"}
    assert client.post(ADMIN + "/" + order["code"] + "/refunds", headers=admin, json=payload).status_code == 200
    with factory.begin() as db:
        db.scalar(sa.select(m.AiRefund)).settled_at = None
    overview = client.get(ADMIN + "/revenue", headers=admin).json()
    assert overview["totals"]["refunded"] == 0 and overview["undated_refunds_excluded"] == 1
    review = client.get(ADMIN + "/review", headers=admin).json()["items"][0]
    assert review["review"] == "refund_date_missing" and review["refunded"] == 10000
    personal = client.get(ORDERS + "/" + order["code"], headers=user).json()
    assert personal["refunded"] == 10000 and personal["needs_review"] and "review" not in personal


def test_admin_limit_includes_csv_and_all_report_routes(shop, monkeypatch):
    from app.api import admin_ai
    client, factory, _, (actor, _, _), (admin, _, _) = shop
    with factory() as db:
        next_window = (db.get(m.AdminReadWindow, actor).minute + 1) * 60
    monkeypatch.setattr(admin_ai, "time", lambda: next_window)
    monkeypatch.setattr(admin_ai, "READS_PER_MINUTE", 2)
    assert client.get(ADMIN, headers=admin).status_code == 200
    assert client.get(ADMIN + "/revenue", headers=admin).status_code == 200
    for path in ["/export.csv", "/review", "/" + "b"*32]:
        r = client.get(ADMIN + path, headers=admin)
        assert r.status_code == 429 and int(r.headers["retry-after"]) > 0


def test_erased_user_history_not_relinked_and_financial_totals_preserved(shop, monkeypatch):
    from app.api import chat
    client, factory, clock, (_, uid, other), (admin, user, stranger) = shop
    order = buy(factory, uid)
    pay(factory, order)
    monkeypatch.setattr(chat.chroma_service, "delete_user", lambda _: None)
    assert client.delete("/auth/me", headers=user).status_code == 204
    assert client.get(ORDERS + "/" + order["code"], headers=stranger).status_code == 404
    assert client.get(order["redirect"]).status_code == 404
    assert not client.get(ADMIN, params={"user_id":uid}, headers=admin).json()["items"]
    row = client.get(ADMIN + "/" + order["code"], headers=admin).json()
    assert row["user_id"] is None and row["payments"] and row["subscription"]["state"] == "anonymized"
    assert client.get(ADMIN + "/revenue", headers=admin).json()["totals"]["gross"] == 50000
    assert order["code"] in client.get(ADMIN + "/export.csv", headers=admin).text


def test_header_key_rate_limit_and_free_order(shop, monkeypatch):
    client, factory, _, (_, uid, _), (admin, user, _) = shop
    offer(client, admin, "starter", 0)
    key = {**user, "Idempotency-Key":"free-order-001"}
    data = {"package_code":"starter", "version":2, "agreement": AGREED}
    assert client.post(ORDERS, headers=key, json={**data,"request_key":"different-key"}).status_code == 422
    first = client.post(ORDERS, headers=key, json=data)
    assert first.status_code == 201 and first.json()["amount"] == 0 and not first.json()["redirect"]
    monkeypatch.setattr(settings, "payment_orders_per_minute", 1)
    assert client.post(ORDERS, headers=key, json=data).json() == first.json()
    assert client.post(ORDERS, headers=user, json=PURCHASE).status_code == 429
    with factory() as db:
        assert db.query(m.AiPayment).count() == 0 and db.query(m.AiSubscription).count() == 1
    assert client.get(PUBLIC + "/subscription", headers=user).json()["current"]["source"] == "free"

def test_comparison_includes_real_fallback_but_never_sells_it(shop, monkeypatch):
    client, factory, clock, (_, uid, _), (admin, user, _) = shop
    from app.core.ai_package_presets import policy
    monkeypatch.setattr(settings, "payment_popular_package", "basic")
    with factory.begin() as db:
        free = db.get(m.AiPackageVersion, (plans.default_code(db), 1))
        free.initial_defaults = policy("default")
    result = client.get(PUBLIC + "/packages", headers=user).json()
    assert len(result["items"]) == 1
    base, paid = result["comparison"]
    assert base["fallback"] and base["term_count"] is None and base["price_vnd"] == 0
    assert base["daily_tokens"] == 20_000 and base["monthly_tokens"] == 300_000
    assert base["requests_per_minute"] == 6 and base["max_input_tokens"] == 3000 and base["max_output_tokens"] == 600
    assert paid["popular"] and "preview" not in base
    assert client.post(ORDERS, headers=user, json={**PURCHASE, "package_code":base["package_code"], "version":1}).status_code == 409
    assert client.get(PUBLIC + "/subscription", headers=user).json()["return_to_free"] is None


def test_concurrent_free_confirmation_saves_one_receipt_and_preserves_paid_access(shop):
    client, factory, clock, (_, uid, _), (admin, user, other) = shop
    pay(factory, buy(factory, uid))
    path = PUBLIC + "/subscription"
    quote = client.get(path, headers=user).json()["return_to_free"]
    assert quote and not quote["confirmed"]
    url = path + "/return-to-free"
    data = {"confirm": True, "key": quote["key"]}
    assert client.post(url, headers=other, json=data).status_code == 409
    assert client.post(url, headers=user, json={**data, "price_vnd": 0}).status_code == 422
    assert client.post(url, headers=user, json={**data, "confirm": False}).status_code == 422
    assert client.post(url, headers=user, json={**data, "key": data["key"] + "wrong"}).status_code == 409
    gate = Barrier(2)

    def accept(_):
        gate.wait()
        return client.post(url, headers=user, json=data)

    with ThreadPoolExecutor(2) as pool:
        replies = list(pool.map(accept, range(2)))
    assert all(row.status_code == 200 and row.json()["confirmed"] for row in replies)
    with factory() as db:
        assert plans.effective_policy(db, uid, clock[0])[0].code == "basic"
        assert db.scalar(sa.select(sa.func.count()).select_from(m.AiOrder)) == 1
        assert not db.scalar(sa.select(m.AiRefund.id))
        assert db.query(m.Notification).filter_by(dedupe_key=data["key"]).count() == 1
        assert db.query(m.AdminAction).filter_by(action="ai_subscription_free_return").count() == 1
    clock[0] += timedelta(days=31)
    assert client.get(path, headers=user).json()["current"]["source"] == "default"
    assert client.post(url, headers=user, json=data).status_code == 409


def test_free_return_accounts_for_queued_renewal_grace_and_stale_consent(shop, monkeypatch):
    monkeypatch.setattr(settings, "subscription_grace_hours", 36)
    client, factory, clock, (_, uid, _), (admin, user, other) = shop
    pay(factory, buy(factory, uid))
    url = PUBLIC + "/subscription"
    def window():
        return client.get(url, headers=user).json()["return_to_free"]

    before = window()
    pay(factory, buy(factory, uid, key="queued-return-test"))
    after = window()
    assert before["key"] != after["key"]
    with factory() as db:
        last = db.scalar(sa.select(m.AiSubscription).order_by(m.AiSubscription.ends_at.desc()))
        assert plans.stamp(last.grace_until) == after["effective_at"]
        assert plans.utc(last.grace_until) - plans.utc(last.ends_at) == timedelta(hours=36)
        expiry = plans.utc(last.grace_until)
    for version, status in [(before, 409), (after, 200)]:
        reply = client.post(url + "/return-to-free", headers=user, json={"confirm": True, "key": version["key"]})
        assert reply.status_code == status, reply.text
    clock[0] = expiry - timedelta(minutes=1)
    assert window()["confirmed"]
    clock[0] = expiry
    assert window() is None
    assert client.get(url, headers=user).json()["current"]["source"] == "default"
