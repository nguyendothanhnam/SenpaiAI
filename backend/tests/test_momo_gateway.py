"""Offline MoMo v2 contract tests. Never use developer credentials or a network."""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
import base64
import hashlib
import hmac
import json
from threading import Barrier
import time

import httpx
import pytest

from app.core.config import settings
from app.models import database as m
from app.services import momo_gateway as mo, payment_operations as ops, payment_gateways as gates
from test_ai_billing import fixture, shop
from test_payment_api import PURCHASE, ORDERS, post_order

IPN_URL = "/api/payments/momo/ipn"
DASH = "/api/admin/ai/payments/"
KEY = b"offline-fixture-only"
TEST_HOST = "https://test-payment.momo.vn"


def signed(row, clock, result=0, **changes):
    code = row["code"]
    fields = dict(partnerCode="FIXTURE_TEST", orderId=code, requestId="pay-" + code, orderInfo="Thanh toán gói AI " + code,
                  amount=row["amount"], orderType="momo_wallet", payType="qr", extraData=base64.b64encode(('{"code":"' + code + '"}').encode()).decode(),
                  resultCode=result, message="OK", transId=1234567,
                  responseTime=int(clock[0].timestamp()*1000))
    fields.update(changes)
    raw = ("accessKey=fixture-access&amount={amount}&extraData={extraData}&message={message}"
           "&orderId={orderId}&orderInfo={orderInfo}&orderType={orderType}&partnerCode={partnerCode}"
           "&payType={payType}&requestId={requestId}&responseTime={responseTime}"
           "&resultCode={resultCode}&transId={transId}").format(**fields)
    fields["signature"] = hmac.new(KEY, raw.encode(), hashlib.sha256).hexdigest()
    return fields


@pytest.fixture
def merchant(shop, monkeypatch):
    monkeypatch.setattr(settings, "payment_provider", "momo")
    monkeypatch.setattr(settings, "payment_mode", "sandbox")
    monkeypatch.setenv("MOMO_PARTNER_CODE", "FIXTURE_TEST")
    monkeypatch.setattr(settings, "momo_redirect_url", "https://example.org/api/payments/momo/return")
    monkeypatch.setattr(settings, "momo_ipn_url", "https://example.org/api/payments/momo/ipn")
    monkeypatch.setenv("MOMO_ACCESS_KEY", "fixture-access")
    monkeypatch.setenv("MOMO_SECRET_KEY", KEY.decode())
    monkeypatch.setattr(ops, "utc_now", lambda: shop[2][0])
    responses = []
    original = httpx.Client

    def handle(request):
        data = json.loads(request.content)
        responses.append(data)
        assert str(request.url).startswith(TEST_HOST + "/v2/gateway/api/")
        action = request.url.path.split("/")[-1]
        reply = {key: data[key] for key in ("partnerCode", "orderId", "requestId")}
        reply.update(resultCode=0, amount=data.get("amount", 50000), responseTime=int(time.time()*1000), transId=1234567)
        if action == "create":
            assert data["requestId"] == "pay-" + data["orderId"]
            assert data["orderInfo"] == "Thanh toán gói AI " + data["orderId"]
            assert json.loads(base64.b64decode(data["extraData"])) == {"code":data["orderId"]}
            raw = ("accessKey=fixture-access&amount={amount}&extraData={extraData}&ipnUrl={ipnUrl}&orderId={orderId}"
                   "&orderInfo={orderInfo}&partnerCode={partnerCode}&redirectUrl={redirectUrl}"
                   "&requestId={requestId}&requestType=captureWallet").format(**data)
            assert hmac.compare_digest(data["signature"], hmac.new(KEY, raw.encode(), hashlib.sha256).hexdigest())
            reply["qrCodeUrl"] = "MoMo-QR-" + data["orderId"]
            reply["deeplink"] = "momo://app?action=payWithApp&sid=fake"
            reply["payUrl"] = TEST_HOST + "/v2/gateway/pay?t=fixture"
        if action == "refund":
            raw = ("accessKey=fixture-access&amount={amount}&description={description}&orderId={orderId}"
                   "&partnerCode={partnerCode}&requestId={requestId}&transId={transId}").format(**data)
            assert hmac.compare_digest(data["signature"], hmac.new(KEY, raw.encode(), hashlib.sha256).hexdigest())
            assert data["transId"] == 1234567
            assert "reason" not in data
        return httpx.Response(200, json=reply)

    monkeypatch.setattr(mo, "httpx", type("Offline", (), {
        "Client": staticmethod(lambda **kw: original(transport=httpx.MockTransport(handle), **kw)),
        **{key: getattr(httpx, key) for key in ("HTTPError", "HTTPStatusError", "TransportError")}}))
    return shop, responses


def test_signed_concurrent_ipn_and_refund(merchant, caplog):
    (client, factory, clock, (_, uid, _), (admin, user, _)), calls = merchant
    row = post_order(client, user)
    assert row["redirect"].startswith(TEST_HOST)
    assert client.post(ORDERS, json=PURCHASE, headers=user).json() == row
    assert len(calls) == 1
    assert client.get("/api/payments/momo/return", params={"orderId":row["code"], "resultCode":0}).status_code == 200
    assert client.get(ORDERS+"/"+row["code"], headers=user).json()["state"] == "pending"
    pointer = client.get("/api/payments/momo/return?orderId="+row["code"]+"&resultCode=0",
                         headers={"Accept-Language": "en"})
    assert "Check again" in pointer.text and "resultCode" not in pointer.text
    assert pointer.headers["referrer-policy"] == "no-referrer"
    fields = signed(row, clock)
    barrier = Barrier(2)

    def send(_):
        barrier.wait()
        return client.post(IPN_URL, json=fields).status_code

    with ThreadPoolExecutor(2) as pool:
        assert list(pool.map(send, range(2))) == [204, 204]
    assert client.post(IPN_URL, json=signed(row, clock, 1006)).status_code == 204
    with factory() as db:
        assert db.query(m.AiSubscription).count() == db.query(m.AiPayment).count() == 1
        assert db.get(m.AiOrder,row["code"]).state == "paid"
    body = dict(request_key="refund-fixture",amount=50000,confirm=True,reason="test return")
    url = "/api/admin/ai/orders/"+row["code"]+"/refunds"
    assert client.post(url, json=body, headers=user).status_code in (401,403)
    first = client.post(url, json=body, headers=admin)
    assert first.status_code == 200 and first.json()["state"] == "succeeded", first.text
    assert client.post(url, json=body, headers=admin).json() == first.json()
    assert len(calls) == 2
    assert KEY.decode() not in caplog.text and fields["signature"] not in caplog.text


@pytest.mark.parametrize("result,expected", [(1001,"failed"), (1005,"expired"), (1006,"cancelled"), (7000,"pending")])
def test_terminal_and_pending_ipns(merchant,result,expected):
    (client,factory,clock,_,(_,user,_)),_ = merchant
    row = post_order(client,user)
    assert client.post(IPN_URL,json=signed(row,clock,result,transId=0)).status_code == 204
    with factory() as db:
        assert db.get(m.AiOrder,row["code"]).state == expected
        assert db.query(m.AiSubscription).count() == 0


def test_bad_signature_wrong_amount_late_and_admin(merchant, monkeypatch):
    (client,factory,clock,_,(admin,user,_)),_ = merchant
    row = post_order(client,user)
    monkeypatch.setattr(settings,"payment_alert_rejected",1)
    for change in ({"signature":"0"*64},{"partnerCode":"other"},{"responseTime":0},
                   {"amount":True},{"currency":"USD"},{"requestId":"different"},{"transId":0}):
        assert client.post(IPN_URL,json={**signed(row,clock), **change}).status_code == 204
    assert client.post(IPN_URL,json=signed(row,clock,amount=2000)).status_code == 204
    clock[0] += timedelta(minutes=40)
    assert client.post(IPN_URL,json=signed(row,clock)).status_code == 204
    assert client.get(DASH+"monitor",headers=user).status_code in (401,403)
    data = client.get(DASH+"monitor",headers=admin).json()
    assert data["rejected"] == 7 and data["discrepancies"] == 1
    assert "rejected" in data["alerts"]
    with factory() as db:
        assert not db.query(m.AiSubscription).count()
        assert db.get(m.AiOrder,row["code"]).review == "late_payment"
    assert row["code"] in client.get(DASH+"reconciliation.csv",headers=admin).text


def test_customer_query_reconciles_without_grant(merchant):
    (client, factory, clock, _, (_, user, stranger)), calls = merchant
    row = post_order(client, user)
    url = ORDERS + "/" + row["code"] + "/support"
    body = {"confirm": True, "request_key": "verify-momo"}
    assert client.post(url, headers=stranger, json=body).status_code == 404
    reply = client.post(url, headers=user, json=body)
    assert reply.json() == {"status":"review", "gateway":"paid", "order":row["code"]}
    assert client.post(url, headers=user, json=body).json()["status"] == "review"
    assert len(calls) == 2
    with factory() as db:
        assert not db.query(m.AiSubscription).count()
        assert db.get(m.AiOrder,row["code"]).review == "missing_local_payment"
    assert client.post(IPN_URL,json=signed(row,clock)).status_code == 204
    assert client.post(url, headers=user, json=body).json()["status"] == "active"


def test_query_never_grants_without_ipn_and_daily_check(merchant):
    (client,factory,clock,_,(admin,user,_)),calls = merchant
    row = post_order(client,user)
    clock[0] += timedelta(minutes=11)
    ops.reconcile(factory,clock[0])
    ops.reconcile(factory,clock[0])
    assert len(calls) == 2
    with factory() as db:
        assert not db.query(m.AiSubscription).count()
        assert db.get(m.AiOrder,row["code"]).review == "missing_local_payment"
        assert db.query(m.Notification).filter_by(type="ai_payment_alert").count() == 1
    assert client.post(IPN_URL,json=signed(row,clock)).status_code == 204
    clock[0] += timedelta(days=1)
    ops.reconcile(factory,clock[0])
    assert len(calls) == 3
    with factory() as db:
        assert db.get(m.AiOrder,row["code"]).state == "paid"
        assert db.get(m.AiOrder,row["code"]).review is None


def test_live_fails_closed_and_limits(merchant, monkeypatch):
    (client,_,_,_,(_,user,_)),calls = merchant
    monkeypatch.setattr(settings,"payment_limit_vnd",49000)
    assert client.post(ORDERS,json=PURCHASE,headers=user).status_code == 409
    monkeypatch.setattr(settings,"payment_mode","live")
    monkeypatch.setattr(settings,"payment_sandbox",False)
    monkeypatch.setattr(settings,"payment_live_enabled",True)
    monkeypatch.setattr(settings,"app_environment","production")
    monkeypatch.setattr(settings,"momo_health_order_id","probe")
    assert gates.status() == "disabled"
    with pytest.raises(gates.GatewayUnavailable):
        gates.gateway("momo_live")
    assert not calls


def test_retry_timeout_and_lost_ack(merchant, monkeypatch):
    (client, factory, clock, _, (_, user, _)), _ = merchant
    attempts = []
    original = httpx.Client
    monkeypatch.setattr(mo.time, "sleep", lambda delay: None)

    def outage(request):
        attempts.append(json.loads(request.content))
        raise httpx.ReadTimeout("offline")

    monkeypatch.setattr(mo.httpx, "Client", staticmethod(
        lambda **kw: original(transport=httpx.MockTransport(outage), **kw)))
    result = client.post(ORDERS, json=PURCHASE, headers=user)
    assert result.status_code == 503
    assert len(attempts) == 2 and attempts[0] == attempts[1]
    assert KEY.decode() not in result.text
    with factory() as db:
        row = db.query(m.AiOrder).one()
        assert row.state == "pending"
        assert ops.metrics(db, clock[0])["error_percent"] == 100
        late = signed({"code":row.code, "amount":row.amount}, clock)
    assert client.post(IPN_URL, json=late).status_code == 204
    with factory() as db:
        assert db.query(m.AiSubscription).count() == 1


def test_ipn_rate_limit_and_merchant_health(merchant, monkeypatch):
    (client, _, clock, _, (_, user, _)), calls = merchant
    monkeypatch.setattr(settings, "payment_ipn_per_minute", 1)
    row = post_order(client,user)
    wrong = {**signed(row,clock), "signature":"invalid"}
    assert client.post(IPN_URL,json=wrong).status_code == 204
    assert client.post(IPN_URL,json=wrong).status_code == 429
    clock[0] += timedelta(minutes=1)
    assert client.post(IPN_URL,json=signed(row,clock)).status_code == 204
    monkeypatch.setattr(settings,"payment_live_enabled", True)
    monkeypatch.setattr(settings,"payment_sandbox", False)
    monkeypatch.setattr(settings,"payment_mode","live")
    monkeypatch.setattr(settings,"app_environment","production")
    monkeypatch.setenv("MOMO_PARTNER_CODE","MERCHANT")
    monkeypatch.setattr(settings,"momo_health_order_id","probe")
    monkeypatch.setenv("MOMO_ACCESS_KEY","sample-access")
    monkeypatch.setenv("MOMO_SECRET_KEY","sample-secret")
    monkeypatch.setattr(mo.MoMo,"post",lambda *args,**kwargs:{"resultCode":13})
    gates.check_settings()
    assert gates.status() == "disabled"
    assert len(calls)==1


def test_time_amount_cap_and_unknown_ipn(merchant,monkeypatch):
    (client, factory, clock, _, (_, user, _)), calls = merchant
    monkeypatch.setattr(settings,"payment_daily_limit_vnd",90000)
    row=post_order(client,user)
    assert client.post(IPN_URL,json=signed(row,clock,1001)).status_code==204
    result=client.post(ORDERS,headers=user,json={**PURCHASE,"request_key":"another-attempt"})
    assert result.status_code==409 and len(calls)==1
    assert client.post(IPN_URL,json=signed(row,clock,transId=1234568)).status_code==204
    with factory() as db:
        assert db.get(m.AiOrder,row["code"]).review == "unexpected_payment"
        assert not db.query(m.AiSubscription).count()


def test_queued_query_marks_expired_and_mismatch(merchant, monkeypatch):
    (client,factory,clock,_,(_,user,_)),_ = merchant
    row = post_order(client,user)
    monkeypatch.setattr(mo.MoMo,"query",lambda self,order: {"resultCode":1005,"amount":order.amount})
    clock[0] += timedelta(minutes=12)
    with factory() as db:
        assert ops.metrics(db,clock[0])["stuck"] == 1
    ops.reconcile(factory,clock[0])
    with factory() as db:
        assert db.get(m.AiOrder,row["code"]).state=="expired"
    monkeypatch.setattr(mo.MoMo,"query",lambda self,order: {"resultCode":0,"amount":9999})
    ops.reconcile(factory,clock[0]+timedelta(days=1))
    with factory() as db:
        assert db.get(m.AiOrder,row["code"]).review == "amount_or_currency_mismatch"
        assert db.query(m.AiSubscription).count() == 0


def test_migration_can_run_twice():
    from pathlib import Path
    from runpy import run_path
    import sqlalchemy as sa
    from alembic.migration import MigrationContext
    from alembic.operations import Operations

    db = sa.create_engine("sqlite://")
    migration = run_path(str(Path(__file__).parents[1]/"alembic/versions/0057_payment_operations.py"))
    with db.begin() as conn, Operations.context(MigrationContext.configure(conn)):
        m.AiOrder.__table__.create(conn)
        migration["upgrade"]()
        migration["upgrade"]()
        assert set(sa.inspect(conn).get_table_names()) >= {"payment_checks","payment_metrics"}


def test_unmatched_signed_payment_is_queued_once(merchant):
    (client,factory,clock,_,(admin,user,_)),_ = merchant
    row = {"code":"d"*32, "amount":50000}
    for _ in range(2):
        assert client.post(IPN_URL,json=signed(row,clock)).status_code == 204
    result = client.get(DASH+"reconciliation",headers=admin).json()["items"]
    assert len(result) == 1 and result[0]["order"] == row["code"]
    assert result[0]["amount"] is None and result[0]["gateway_amount"] == 50000
    assert client.get(DASH+"monitor",headers=admin).json()["discrepancies"] == 1
    with factory() as db:
        assert db.query(m.AiSubscription).count() == 0
        assert db.query(m.AiPayment).count() == 0


def test_concurrent_checkout_claim_creates_one_remote_wallet(merchant):
    (client, factory, clock, _, (_, user, _)), requests = merchant
    barrier = Barrier(2)

    def start(_):
        barrier.wait()
        return client.post(ORDERS, json=PURCHASE, headers=user).status_code

    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(start, (1, 2))) in ([201, 409], [201, 201])
    with factory() as db:
        assert db.query(m.AiOrderRequest).count() == db.query(m.AiOrder).count() == 1
    assert len(requests) == 1


def test_post_rejects_undocumented_response_and_unsafe_urls(merchant, monkeypatch):
    (_, _, _, _, _), _ = merchant
    original = httpx.Client
    body = {"partnerCode": settings.momo_partner_code, "orderId":"a"*32,"requestId":"pay-"+"a"*32,
            "resultCode":0,"amount":50000,"responseTime":int(time.time()*1000),
            "payUrl":TEST_HOST+"/v2/gateway/pay?t=fixture"}
    monkeypatch.setattr(mo.httpx, "Client", staticmethod(lambda **kw: original(
        transport=httpx.MockTransport(lambda req:httpx.Response(200, json=body)), **kw)))
    adapter = gates.gateway("momo")
    snapshot = type("Example",(),{"code":"a"*32,"amount":50000,"currency":"VND"})
    for key,value in [("signature","0"*64),("payUrl",TEST_HOST+".invalid/v2/gateway/pay?t=probe"),
                      ("requestId","wrong"),("amount",50000.0),("responseTime",0)]:
        before = body.get(key)
        body[key]=value
        with pytest.raises(gates.GatewayUnavailable):
            adapter.checkout(snapshot,None)
        if before is None:
            body.pop(key)
        else:
            body[key] = before
    assert adapter.failed == adapter.calls == 5


def test_momo_ip_and_secret_gates(merchant,monkeypatch):
    (client,_,clock,_,(_,user,_)), responses = merchant
    row = post_order(client,user)
    monkeypatch.setattr(settings,"momo_ipn_ips","192.0.2.1")
    assert client.post(IPN_URL,headers={"X-Forwarded-For":"192.0.2.1"},json=signed(row,clock)).status_code==403
    monkeypatch.delenv("MOMO_SECRET_KEY")
    assert gates.status()=="disabled"
    assert client.post(IPN_URL,json=signed(row,clock)).status_code==503
    assert len(responses)==1
