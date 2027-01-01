"""Offline tests only: the MoMo transport is overridden even when credentials are present."""
import base64
import hashlib
import hmac
import json
import secrets
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from io import BytesIO
from threading import Barrier
from uuid import uuid4

import httpx
import pytest
from fastapi import HTTPException
from PIL import Image

from app.core.config import settings
from app.models import database as m
from app.services import ai_billing as billing, momo_gateway as mo, payment_operations as ops
from app.services import payment_controls as controls, momo_session
from app.services.payment_gateways import GatewayUnavailable, status
from test_ai_billing import fixture, shop
from test_payment_api import post_order, ORDERS, PURCHASE
from test_momo_gateway import merchant, signed, IPN_URL, TEST_HOST, KEY

CONTROL = "/api/admin/ai/payments/controls"


def control(**changes):
    return dict({"provider":"momo", "version":0, "request_id":str(uuid4()), "paused":True,
                 "allowed":[], "reason":"Emergency test", "confirm":True}, **changes)


def test_recover_encrypted_checkout_with_qr(merchant):
    (client, factory, clock, _, (_, user, other)), calls = merchant
    row = post_order(client, user)
    code = row["code"]
    url = ORDERS + "/" + code
    assert row["qr_png"].startswith("data:image/png;base64,")
    assert row["deeplink"].startswith("momo://app?")
    assert client.get(url, headers=other).status_code == 404
    assert client.get(url, headers=user).json()["qr_png"] == row["qr_png"]
    assert client.post(url + "/resume", headers=user).json()["redirect"] == row["redirect"]
    assert len(calls) == 1
    with factory() as db:
        token = db.get(m.PaymentCheck, code).wallet_session
        assert all(x not in token for x in ("MoMo-QR-", "momo://", TEST_HOST, KEY.decode(), settings.momo_partner_code))
        with pytest.raises(GatewayUnavailable):
            momo_session.recover(mo.MoMo(), "f" * 32, token)
    assert client.post(IPN_URL, json=signed(row, clock)).status_code == 204
    assert "qr_png" not in client.get(url, headers=user).json()
    with factory() as db:
        assert db.get(m.PaymentCheck, code).wallet_session is None


def test_qr_round_trip():
    cv2 = pytest.importorskip("cv2")
    data = "00020101021226110007vn.momo-Đơn-thử-42"
    raw = base64.b64decode(momo_session.png(data).partition(",")[2])
    with Image.open(BytesIO(raw)) as img:
        assert img.format == "PNG" and img.width == img.height
    import numpy as np
    assert cv2.QRCodeDetector().detectAndDecode(cv2.imdecode(np.frombuffer(raw, np.uint8), 0))[0] == data


def test_controls_admin_only_replay_race_and_immediate_stop(merchant):
    (client, factory, clock, (_, uid, _), (admin, user, _)), calls = merchant
    row = post_order(client, user)
    body = control(allowed=[uid])
    assert client.get(CONTROL, headers=user).status_code in (401, 403)
    assert client.put(CONTROL, headers=user, json=body).status_code in (401, 403)
    assert client.put(CONTROL, headers=admin, json={**body,"confirm":False}).status_code == 422
    assert client.put(CONTROL, headers=admin, json={**body,"reason":" "}).status_code == 422
    barrier = Barrier(2)

    def pause(_):
        barrier.wait()
        return client.put(CONTROL, headers=admin, json=body)

    with ThreadPoolExecutor(2) as pool:
        replies = list(pool.map(pause, range(2)))
    assert [r.status_code for r in replies] == [200,200]
    assert replies[0].json() == replies[1].json() == {"version":1}
    assert client.put(CONTROL, headers=admin, json={**body,"paused":False}).status_code == 409
    assert client.put(CONTROL, headers=admin, json=control()).status_code == 409
    with factory() as db:
        assert db.query(m.PaymentControlRequest).count() == 1
        assert db.query(m.AdminAction).filter_by(action="ai_payment_controls_changed").count() == 1
    assert client.get(CONTROL, headers=admin).json()["allowed"] == [uid]
    status_row = client.get("/api/payments/mode", headers=user).json()
    assert status_row["payment_mode"] == "disabled" and status_row["configured_mode"] == "sandbox"
    assert status_row["payment_paused"] and not status_row["can_checkout"]
    assert client.post(ORDERS, json=PURCHASE, headers=user).status_code == 409
    assert client.post(ORDERS+"/"+row["code"]+"/resume", headers=user).status_code == 409
    assert "qr_png" not in client.get(ORDERS+"/"+row["code"], headers=user).json()
    assert len(calls) == 1
    assert client.post(IPN_URL, json=signed(row, clock)).status_code == 204
    assert client.put(CONTROL, headers=admin, json=control(version=1,paused=False)).status_code == 200
    with factory() as db:
        assert db.get(m.AiOrder,row["code"]).state == "paid"


def test_trial_deny_by_default_and_caps(merchant, monkeypatch):
    (client, factory, clock, (_, uid, other), (admin, user, stranger)), calls = merchant
    monkeypatch.setattr(settings, "payment_mode", "live")
    monkeypatch.setattr(settings, "payment_live_trial", True)
    with factory() as db, pytest.raises(HTTPException) as failure:
        controls.guard(db, uid)
    assert failure.value.status_code == 403
    reply = client.put(CONTROL, headers=admin, json=control(provider="momo_live",paused=False,allowed=[uid]))
    assert reply.status_code == 200
    with factory() as db:
        controls.guard(db, uid)
        with pytest.raises(HTTPException) as failure:
            controls.guard(db, other)
        assert failure.value.status_code == 403
    assert client.post(ORDERS,json=PURCHASE, headers=user).status_code == 503
    assert not calls
    monkeypatch.setattr(settings, "payment_mode", "sandbox")
    monkeypatch.setattr(settings, "payment_global_daily_limit_vnd", 50000)
    post_order(client, user)
    assert client.post(ORDERS,json=PURCHASE,headers=stranger).status_code == 409
    assert len(calls) == 1


def test_authenticated_query_races_ipn(merchant, monkeypatch):
    (client, factory, clock, _, (_, user, _)), calls = merchant
    row = post_order(client, user)
    clock[0] += timedelta(minutes=4)
    barrier = Barrier(2)

    def transport(self, action, code, request, keys, **data):
        assert action == 'query'
        barrier.wait(timeout=8)
        return dict(resultCode=0, responseTime=int(clock[0].timestamp()*1000), amount=50000,
                    extraData=calls[0]["extraData"], transId=1234567)

    monkeypatch.setattr(mo.MoMo,"post",transport)
    with ThreadPoolExecutor(2) as pool:
        job = pool.submit(ops.reconcile, factory, clock[0])
        barrier.wait(timeout=8)
        assert client.post(IPN_URL,json=signed(row,clock)).status_code == 204
        job.result()
    with factory() as db:
        assert db.query(m.AiPayment).count() == db.query(m.AiSubscription).count() == 1
        assert db.get(m.AiOrder,row["code"]).review is None


@pytest.mark.parametrize("change,expected", [({}, "paid"), ({"amount":50001},"pending"),
                                             ({"refundTrans":[{}]},"pending"), ({"transId":False},"pending")])
def test_authenticated_query_without_ipn(merchant, monkeypatch, change, expected):
    (client, factory, clock, _, (_, user, _)), calls = merchant
    row = post_order(client, user)
    monkeypatch.setattr(mo.time, "time", lambda: clock[0].timestamp())
    original = httpx.Client

    def query(request):
        req = json.loads(request.content)
        raw = ("accessKey=fixture-access&orderId={orderId}&partnerCode={partnerCode}&requestId={requestId}").format(**req)
        assert hmac.compare_digest(req["signature"], hmac.new(KEY, raw.encode(), hashlib.sha256).hexdigest())
        reply = {k:req[k] for k in ("orderId","partnerCode","requestId")}
        reply.update(amount=50000,resultCode=0,transId=1234567,extraData=calls[0]["extraData"],
                     responseTime=int(time.time()*1000))
        return httpx.Response(200,json={**reply,**change})
    monkeypatch.setattr(mo.httpx,"Client",staticmethod(lambda **kw: original(transport=httpx.MockTransport(query),**kw)))
    client.post(ORDERS+"/"+row["code"]+"/support",json={"confirm":True,"request_key":"support-01"},headers=user)
    with factory() as db:
        order = db.get(m.AiOrder,row["code"])
        assert order.state == expected
        assert bool(order.review) == (expected != "paid")
        assert db.query(m.AiSubscription).count() == (expected == "paid")
        if expected == "paid":
            assert not db.query(m.AiPayment).one().signature_valid
    if expected == "paid":
        assert client.post(IPN_URL,json=signed(row,clock)).status_code == 204
        with factory() as db:
            assert db.query(m.AiSubscription).count() == 1


def test_partial_and_rest_refund(merchant):
    (client, factory, clock, _, (admin, user, _)), calls = merchant
    row = post_order(client,user)
    client.post(IPN_URL,json=signed(row,clock))
    path = "/api/admin/ai/orders/"+row["code"]+"/refunds"
    def refund(key, amount):
        body = {"amount":amount, "confirm":True, "reason":"Return purchase", "request_key":key}
        return client.post(path,headers=admin,json=body)
    assert refund("partial-key", 15000).json()["state"] == "succeeded"
    assert refund("partial-key", 15000).json()["state"] == "succeeded"
    with factory() as db:
        assert db.get(m.AiOrder,row["code"]).state == "partially_refunded"
    assert refund("rest-key", 35000).json()["state"] == "succeeded"
    assert len(calls) == 3
    with factory() as db:
        assert db.get(m.AiOrder,row["code"]).state == "refunded"


def test_migration_idempotent():
    from runpy import run_path
    import sqlalchemy as sa
    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    engine = sa.create_engine("sqlite://")
    migration = run_path("alembic/versions/0059_momo_controls.py")
    with engine.begin() as conn, Operations.context(MigrationContext.configure(conn)):
        m.AiOrder.__table__.create(conn)
        run_path("alembic/versions/0057_payment_operations.py")["upgrade"]()
        for _ in range(2):
            migration["upgrade"]()
        assert {c["name"] for c in sa.inspect(conn).get_columns("payment_checks")} >= {
            "wallet_session","observed_txn","checkout_attempted"}


def test_concurrent_daily_limit(merchant, monkeypatch):
    (client, factory, clock, _, (_, user, second)), calls = merchant
    monkeypatch.setattr(settings, "payment_global_daily_limit_vnd", 50000)
    barrier = Barrier(2)

    def create(headers):
        barrier.wait()
        return client.post(ORDERS, json=PURCHASE, headers=headers).status_code

    with ThreadPoolExecutor(2) as pool:
        assert sorted(pool.map(create, (user, second))) == [201, 409]
    assert len(calls) == 1
    with factory() as db:
        assert db.query(m.AiOrder).count() == db.query(m.AiOrderRequest).count() == 1


def test_concurrent_resume_and_conflicting_transaction(merchant):
    (client, factory, clock, _, (_, user, _)), calls = merchant
    row = post_order(client, user)
    barrier = Barrier(3)

    def resume(_):
        barrier.wait()
        return client.post(ORDERS+"/"+row["code"]+"/resume", headers=user).json()

    with ThreadPoolExecutor(3) as pool:
        assert all(reply == row for reply in pool.map(resume, range(3)))
    assert len(calls) == 1
    for data in (signed(row,clock,7000), signed(row,clock,transId=1112223), signed(row,clock)):
        assert client.post(IPN_URL,json=data).status_code == 204
    with factory() as db:
        assert db.get(m.AiOrder,row["code"]).review
        assert not db.query(m.AiSubscription).count()


def test_ipn_and_returns_never_trust_query_or_reveal_credentials(merchant, caplog):
    (client, factory, clock, _, (admin, user, _)), calls = merchant
    row = post_order(client,user)
    data = signed(row, clock)
    response = client.get("/api/payments/momo/return", params=data)
    assert response.status_code == 200
    data["signature"] = "f" * 64
    ipn = client.post(IPN_URL,json=data)
    assert ipn.status_code == 204 and ipn.content == b""
    with factory() as db:
        assert not db.query(m.AiPayment).count()
    assert client.put(CONTROL, headers=admin, json=control(reason=KEY.decode())).status_code == 200
    with factory() as db:
        item = db.query(m.AdminAction).filter_by(action="ai_payment_controls_changed").one()
        assert item.after["reason"] == "[redacted]"
    for value in (KEY.decode(), settings.momo_partner_code, mo.MoMo().access, data["signature"]):
        assert value not in caplog.text + response.text + str(row)


def test_callback_and_url_config_cannot_redirect_credentials(merchant,monkeypatch):
    for field, value in [("momo_sandbox_api","https://example.org"),
                         ("momo_ipn_url","http://localhost/api/payments/momo/ipn"),
                         ("momo_ipn_url","https://127.0.0.1/api/payments/momo/ipn"),
                         ("momo_request_type","other")]:
        with monkeypatch.context() as patch:
            patch.setattr(settings,field,value)
            with pytest.raises(GatewayUnavailable):
                mo.MoMo()
    with pytest.raises(GatewayUnavailable):
        momo_session.wallet_fields(mo.MoMo(), {"payUrl":TEST_HOST+"/v2/gateway/pay?k="+KEY.decode()})
    session = momo_session.wallet_fields(mo.MoMo(), {"payUrl":TEST_HOST+"/v2/gateway/pay?x=0",
        "deeplink":"javascript:bad"})
    assert session == {"payUrl":TEST_HOST+"/v2/gateway/pay?x=0"}


def test_concurrent_refund_same_key_partial_and_rejection(merchant, monkeypatch):
    (client, factory, clock, _, (admin, user, _)), calls = merchant
    row = post_order(client,user)
    client.post(IPN_URL,json=signed(row,clock))
    url = "/api/admin/ai/orders/"+row["code"]+"/refunds"
    body = dict(request_key="refund-claim", amount=15000, confirm=True, reason="Duplicate billing")
    barrier = Barrier(2)

    def refund(_):
        barrier.wait()
        return client.post(url,headers=admin,json=body).json()

    with ThreadPoolExecutor(2) as pool:
        replies = list(pool.map(refund, (1,2)))
    assert replies[0]["id"] == replies[1]["id"]
    assert len(calls) == 2
    monkeypatch.setattr(mo.MoMo,"post",lambda *a,**kw: {"resultCode":1088,"amount":15000})
    res = client.post(url,headers=admin,json={**body,"request_key":"refund-denied"})
    assert res.json()["state"] == "failed"
    with factory() as db:
        assert db.get(m.AiOrder,row["code"]).state == "partially_refunded"
        assert db.query(m.AiRefund).filter_by(state="succeeded").count() == 1


def test_deadline_prevents_activation_by_query(merchant,monkeypatch):
    (client, factory, clock, _, (_, user, _)), calls = merchant
    row = post_order(client,user)
    clock[0] += timedelta(minutes=settings.payment_ttl_minutes+1)

    def query(self, action, code, request, keys, **data):
        return dict(resultCode=0,responseTime=int(clock[0].timestamp()*1000),amount=row["amount"],
                    extraData=calls[0]["extraData"],transId=1234567)
    monkeypatch.setattr(mo.MoMo,"post",query)
    ops.reconcile(factory,clock[0])
    with factory() as db:
        assert db.get(m.AiOrder,row["code"]).state == "expired"
        assert db.get(m.PaymentCheck,row["code"]).issue
        assert db.query(m.AiSubscription).count() == 0


def test_live_needs_a_valid_production_probe_and_public_dns(merchant, monkeypatch):
    # Use random, isolated fake credentials and intercept DNS and the adapter.
    from app.services import sales_records
    monkeypatch.setenv("MOMO_PARTNER_CODE", secrets.token_hex(10))
    monkeypatch.setenv("MOMO_ACCESS_KEY", secrets.token_hex(12))
    monkeypatch.setenv("MOMO_SECRET_KEY", secrets.token_hex(20))
    monkeypatch.setattr(settings, "payment_mode", "live")
    monkeypatch.setattr(settings, "payment_sandbox", False)
    monkeypatch.setattr(settings, "payment_live_enabled", True)
    monkeypatch.setattr(settings, "app_environment", "production")
    monkeypatch.setattr(settings, "allowed_hosts", ["example.org"])
    monkeypatch.setattr(settings, "momo_health_order_id", "PROBE-1")
    monkeypatch.setattr(sales_records, "ready", lambda _: True)
    monkeypatch.setattr(sales_records, "publication", lambda: {})
    monkeypatch.setattr(mo, "health", {})
    adapter = mo.MoMo()
    assert status() == "disabled"
    monkeypatch.setattr(mo.socket, "getaddrinfo", lambda *a,**k: [(None,None,None,None,("127.0.0.1",443))])
    with pytest.raises(GatewayUnavailable):
        adapter.healthcheck()
    monkeypatch.setattr(mo.socket, "getaddrinfo", lambda *a,**k: [(None,None,None,None,("1.1.1.1",443))])
    monkeypatch.setattr(adapter, "post", lambda *a,**k: {"resultCode":0,"amount":50000,"transId":5})
    adapter.healthcheck()
    assert status() == "live"
    monkeypatch.setattr(settings, "payment_live_enabled", False)
    assert status() == "disabled"
    monkeypatch.setattr(settings, "payment_live_enabled", True)
    monkeypatch.setenv("MOMO_SECRET_KEY", secrets.token_hex(20))
    assert status() == "disabled"


def test_wrong_ipn_fields_must_not_activate_even_if_signed(merchant):
    (client, factory, clock, _, (_, user, _)), calls = merchant
    row = post_order(client,user)
    for patch in ({"extraData":""}, {"partnerCode":"UNRELATED"}, {"orderType":"unrecognized"},
                  {"orderInfo":"altered"}, {"requestId":row["code"]}, {"amount":False}):
        response = client.post(IPN_URL,json=signed(row,clock,**patch))
        assert response.status_code == 204 and not response.content
    with factory() as db:
        assert not db.query(m.AiPayment).count()
        assert not db.query(m.AiSubscription).count()


def test_controls_cannot_accept_direct_user_or_stale_revision(merchant):
    (client, factory, clock, (aid, uid, _), (admin, user, _)), calls = merchant
    assert client.put(CONTROL,headers=admin,json=control(allowed=[aid])).status_code == 422
    assert client.put(CONTROL,headers=admin,json=control(allowed=[True])).status_code == 422
    assert client.put(CONTROL,headers=admin,json=control(allowed=[uid,uid])).status_code == 200
    assert client.get(CONTROL,headers=admin).json()["allowed"] == [uid]
    assert client.put(CONTROL,headers=admin,json=control(paused=False)).status_code == 409


@pytest.mark.parametrize("key",["wallet_expired","wallet_failed","wallet_pending","wallet_cancelled"])
def test_provider_errors_use_localized_public_messages(merchant, monkeypatch, key):
    (client, factory, clock, _, (_, user, _)), calls = merchant
    reason = {"wallet_expired":1005,"wallet_failed":1001,"wallet_pending":1000,"wallet_cancelled":1006}[key]
    def error(self, *args, **kwargs):
        return {"resultCode":reason, "message":KEY.decode()}
    monkeypatch.setattr(mo.MoMo, "post", error)
    result = client.post(ORDERS,json=PURCHASE,headers={**user,"Accept-Language":"en-US"})
    assert result.status_code == 503 and result.json()["detail"] == "sandbox_unavailable"
    assert result.json()["message"] == billing.TEXT["en"][key]
    assert KEY.decode() not in result.text


def test_paused_checkout_does_not_swallow_delayed_money_or_repeat_receipts(merchant):
    (client, factory, clock, _, (admin,user,_)), calls = merchant
    row = post_order(client, user)
    assert client.put(CONTROL,headers=admin,json=control()).status_code == 200
    clock[0] += timedelta(minutes=1+settings.payment_ttl_minutes)
    fields = signed(row, clock)
    for _ in range(2):
        assert client.post(IPN_URL, json=fields).status_code == 204
    with factory() as db:
        order = db.get(m.AiOrder, row["code"])
        assert order.state == "expired" and order.review == "late_payment"
        assert db.query(m.AiPayment).count() == 1
        assert not db.query(m.AiSubscription).count()
    url = "/api/admin/ai/payments/reconciliation.csv"
    assert row["code"] in client.get(url, headers=admin).text
    assert client.get(url, headers=user).status_code in (401,403)


def test_wrong_query_request_identity_is_rejected(merchant, monkeypatch):
    handler = mo.MoMo()
    original = httpx.Client

    def corrupt(request):
        body = json.loads(request.content)
        assert body["lang"] == "vi"
        return httpx.Response(200,json={"partnerCode":body["partnerCode"],"orderId":body["orderId"],
                                        "requestId":"wrong","resultCode":0,
                                        "responseTime":int(time.time()*1000),"transId":1234567})
    monkeypatch.setattr(mo.httpx,"Client",staticmethod(lambda **kw: original(transport=httpx.MockTransport(corrupt),**kw)))
    with pytest.raises(GatewayUnavailable):
        handler.query(type("Snapshot",(),{"code":"b"*32}))
    assert handler.failed == 1
