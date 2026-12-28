"""Financial boundaries with the real checkout path and an isolated ledger."""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta

import pytest

from app.models import database as m
from app.services import sales_records as sales, ai_billing as billing, production_security
from app.services import payment_operations as ops
from app.services.personal_export import export_ai_data
from test_payment_api import fixture, shop, post_order, PURCHASE, PUBLIC, ORDERS, pay


def test_publication_and_explicit_agreement(shop, monkeypatch):
    client, factory, clock, (_, uid, _), (_, user, stranger) = shop
    doc = client.get(PUBLIC + "/publication").json()
    for language, pages in doc["documents"].items():
        assert language in ("vi", "en")
        assert set(pages) == {"terms", "refund", "privacy"}
        assert all(title and body for sections in pages.values() for title, body in sections)
    body = dict(PURCHASE)
    agreement = body.pop("agreement")
    assert client.post(ORDERS, headers=user, json=body).status_code == 422
    for value in [False, 1, "yes"]:
        body["agreement"] = {**agreement, "accepted": value}
        assert client.post(ORDERS, headers=user, json=body).status_code == 422
    order = post_order(client, user)
    path = ORDERS + "/" + order["code"]
    before = client.get(path, headers=user).json()
    assert before["consent"]["publication"] == doc
    assert before["consent"]["at"] and before["receipt"] is None
    monkeypatch.setattr(sales.settings, "payment_policy_revision", "second")
    assert post_order(client, user)["code"] == order["code"]
    pay(factory, order)
    assert client.post(ORDERS, headers=user, json={**PURCHASE, "request_key":"policy-retry1"}).status_code == 409
    latest = sales.publication()
    renewed = post_order(client, user, request_key="policy-retry2",
                         agreement={**agreement, "version":latest["version"], "language":"en"})
    assert client.get(ORDERS + "/" + renewed["code"], headers=user).json()["consent"]["language"] == "en"
    assert client.get(path, headers=stranger).status_code == 404
    detail = client.get(path, headers=user).json()
    assert detail["consent"] == before["consent"]
    receipt = detail["receipt"]
    assert receipt["seller"] == doc["seller"]
    assert receipt["number"] == "BN-" + order["code"]
    assert receipt["words"]["vi"] == "Năm mươi nghìn đồng"
    assert receipt["words"]["en"].lower().startswith("fifty thousand")
    assert receipt["issued_at"] == detail["paid_at"]
    with factory() as db:
        assert db.query(m.Notification).filter_by(type="ai_receipt",user_id=uid).count() == 1
        data = export_ai_data(db, uid)
        assert len(data["ai_orders"]) == 2
        assert "support_key" not in data["order_records"][0]
        assert all("transaction" not in name for name in data["ai_payments"][0])


def test_owner_support_and_duplicate_requests(shop):
    client, factory, clock, _, (_, user, stranger) = shop
    row = post_order(client, user)
    url = ORDERS + "/" + row["code"] + "/support"
    def submit(auth):
        return client.post(url, headers=auth, json={"confirm":True, "request_key":"check-1234"})
    assert submit(stranger).status_code == 404
    with ThreadPoolExecutor(max_workers=2) as pool:
        replies = list(pool.map(submit, [user,user]))
    assert all(r.status_code == 200 for r in replies)
    assert submit(user).json()["status"] == "review"
    with factory() as db:
        assert db.get(m.AiOrder,row["code"]).review == "payment_support"
        assert db.query(m.AiSubscription).count() == 0
        assert db.query(m.Notification).filter_by(type="ai_payment_alert").count() == 1
    pay(factory,row)
    assert submit(user).json()["status"] == "active"
    clock[0] += timedelta(days=365)
    assert client.get(url.removesuffix("/support"), headers=user).json()["support_status"] == "ended"
    with factory() as db:
        assert db.query(m.AiSubscription).count() == 1


def test_retention_and_erasure(shop, monkeypatch):
    client, factory, clock, (_, uid, _), (_, user, _) = shop
    monkeypatch.setattr(sales.settings, "financial_retention_days", 15)
    agreement = {**PURCHASE["agreement"],"version":sales.publication()["version"]}
    row = post_order(client,user,agreement=agreement)
    pay(factory,row)
    with factory.begin() as db:
        record = db.get(m.OrderRecord,row["code"])
        sales.maintenance(db,clock[0]+timedelta(days=14))
        assert record.buyer
        sales.maintenance(db,clock[0]+timedelta(days=16))
        assert record.buyer is None
    second = post_order(client,user,agreement=agreement,request_key="second-buy")
    pay(factory,second)
    with factory.begin() as db:
        billing.anonymize(db,uid)
        db.flush()
        assert all(record.buyer is None for record in db.query(m.OrderRecord))
        assert db.query(m.AiOrder).filter_by(user_id=None).count() == 2
        assert db.query(m.AiPayment).count() == 2


def test_words_and_document_revision(monkeypatch):
    assert sales.amount_words(1001005,"vi") == "Một triệu không trăm lẻ một nghìn không trăm lẻ năm đồng"
    assert sales.amount_words(215,"vi") == "Hai trăm mười lăm đồng"
    assert sales.amount_words(21025,"en").startswith("Twenty-one thousand twenty-five")
    assert sales.amount_words(9999999999,"vi").startswith("Chín tỷ")
    before = sales.publication()
    monkeypatch.setitem(sales.LABELS["en"]["legal"],"terms",[["New","Text"]])
    assert before["version"] != sales.publication()["version"]
    assert not sales.ready(before)


def test_production_boundary(monkeypatch):
    cfg = sales.settings
    monkeypatch.setattr(cfg,"app_environment","production")
    monkeypatch.setattr(cfg,"allowed_origins",["https://app.senpaiai.vn"])
    monkeypatch.setattr(cfg,"allowed_hosts",["api.senpaiai.vn"])
    assert production_security.browser_boundary(cfg)[1] == ["api.senpaiai.vn"]
    monkeypatch.setattr(cfg,"debug",True)
    with pytest.raises(RuntimeError):
        production_security.validate(cfg)
    for origin in ("*", "http://localhost", "https://*.senpaiai.vn", "https://app.senpaiai.vn/path"):
        monkeypatch.setattr(cfg,"allowed_origins",[origin])
        with pytest.raises(RuntimeError):
            production_security.browser_boundary(cfg)


def test_provider_switch_routes_to_manual_review(shop, monkeypatch):
    client, factory, _, _, (_, user, _) = shop
    row = post_order(client, user)
    monkeypatch.setattr(ops, 'provider_id', lambda: 'never-contact')
    def offline(provider):
        assert provider == row["provider"]
        raise ops.GatewayUnavailable()
    monkeypatch.setattr(ops, 'gateway', offline)
    url = ORDERS + "/" + row["code"] + "/support"
    request = {"confirm": True, "request_key": "provider-switch"}
    response = client.post(url, headers=user, json=request)
    assert response.json() == {"status":"review","gateway":"unavailable","order":row["code"]}
    with factory() as db:
        assert db.get(m.AiOrder,row["code"]).review == "payment_support"
        assert not db.query(m.AiSubscription).count()


def test_seller_readiness_and_production_guards(monkeypatch):
    cfg = sales.settings
    for key, value in {
        "app_environment": "production", "secret_key": "unique-fixture-check-for-session-release-12",
        "database_url":"postgresql://app:fixture-for-test@db/app",
        "allowed_origins":["https://app.senpaiai.vn"], "allowed_hosts":["api.senpaiai.vn"],
        "payment_provider":"mock", "debug":False, "access_token_expire_minutes":20,
        "refresh_token_expire_days":7, "seller_name":"Example merchant", "seller_address":"Example city",
        "seller_support_email":"help@example.org", "seller_tax_included":False, "seller_tax_id":"",
        "payment_policy_revision":"approved-test", "payment_policy_approved":True,
        "financial_retention_days":15,
    }.items():
        monkeypatch.setattr(cfg,key,value)
    production_security.validate(cfg)
    assert sales.ready(sales.publication())
    for key, value in (("secret_key","changeme"), ("database_url","postgresql://db:password@db/app"),
                       ("debug",True), ("access_token_expire_minutes",31), ("refresh_token_expire_days",15),
                       ("listening_media_dir",".")):
        with monkeypatch.context() as ctx:
            ctx.setattr(cfg,key,value)
            with pytest.raises(RuntimeError):
                production_security.validate(cfg)
    for key, value in (("seller_support_email",""), ("seller_tax_included",None),
                       ("payment_policy_approved",False), ("financial_retention_days",None)):
        with monkeypatch.context() as ctx:
            ctx.setattr(cfg,key,value)
            assert not sales.ready(sales.publication())


def test_headers_hide_personal_payment_data():
    from starlette.applications import Starlette
    from starlette.testclient import TestClient
    from starlette.responses import JSONResponse
    from starlette.routing import Route

    def response(request):
        return JSONResponse({"ok":True})

    app = Starlette(routes=[Route("/api/payments/publication", response)])
    with TestClient(production_security.SecurityHeaders(app, production=True)) as client:
        headers = client.get("/api/payments/publication").headers
        assert "no-store" in headers["cache-control"]
        assert headers["x-frame-options"] == "DENY"
        assert headers["x-content-type-options"] == "nosniff"
        assert headers["referrer-policy"] == "no-referrer"
        assert "frame-ancestors 'none'" in headers["content-security-policy"]
        assert "max-age=" in headers["strict-transport-security"]
