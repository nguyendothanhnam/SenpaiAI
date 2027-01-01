"""Sandbox gateway callbacks, authenticated checkout and administrative reporting."""
import hmac
import json
import logging
import re
import time
from html import escape
from uuid import UUID
from typing import Annotated, Literal
from urllib.parse import parse_qsl

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Path, Query, Request
from fastapi.responses import HTMLResponse, JSONResponse, Response
from fastapi.routing import APIRoute
from fastapi.exceptions import RequestValidationError
from pydantic import Field
from sqlalchemy import select
from sqlalchemy.orm import sessionmaker
from sqlalchemy.exc import SQLAlchemyError

from ..core.auth import get_current_active_user, require_admin
from ..core.database import get_db
from ..core.config import settings
from ..models import database as m
from ..models.ai_package import Code, Confirmed, Payload, Reason
from ..services import billing_reports as reports
from .admin_ai import limit_admin_reads
from ..services import ai_billing as billing
from ..services.payment_gateways import gateway, GatewayUnavailable, provider_id, mode, display
from ..services import payment_operations as operations, sales_records as sales
from ..services.momo_gateway import unique_fields


class RedactPaymentQuery(logging.Filter):
    def filter(self, record):
        if isinstance(record.args, tuple) and len(record.args) == 5:
            host, method, path, protocol, status = record.args
            if isinstance(path, str) and path.startswith("/api/payments/"):
                record.args = (host, method, "/api/payments/[redacted]", protocol, status)
        return True


class PaymentRoute(APIRoute):
    def get_route_handler(self):
        handle = super().get_route_handler()

        async def safe(request):
            try:
                response = await handle(request)
            except GatewayUnavailable as error:
                language = request.headers.get("accept-language", "").lower().split(",")[0]
                labels = billing.TEXT["en" if language.startswith("en") else "vi"]
                key = error.args[0] if error.args and error.args[0] in {
                    "wallet_expired", "wallet_cancelled", "wallet_failed", "wallet_pending"} else "wallet_unavailable"
                return JSONResponse({"detail": "sandbox_unavailable", "message": labels[key]},
                                    status_code=503, headers={"Cache-Control":"no-store"})
            except RequestValidationError:
                raise HTTPException(422, "invalid_payment_request") from None
            except SQLAlchemyError:
                raise HTTPException(503, "payment_unavailable") from None
            response.headers.update({"Cache-Control": "no-store", "Referrer-Policy": "no-referrer",
                                     "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; "
                                                                "form-action 'self'; frame-ancestors 'none'"})
            return response
        return safe


router = APIRouter(prefix="/api", route_class=PaymentRoute)
MESSAGES = {"00": "Confirm Success", "01": "Order not Found", "02": "Order already confirmed",
            "04": "Invalid Amount", "97": "Invalid Checksum", "99": "Unknown error"}


def params(raw):
    if len(raw) > 8192:
        raise ValueError()
    pairs = parse_qsl(raw.decode("ascii"), max_num_fields=40, keep_blank_values=True,
                      strict_parsing=True, errors="strict")
    if len(dict(pairs)) != len(pairs) or any(len(key) > 64 or len(value) > 512 for key, value in pairs):
        raise ValueError()
    return dict(pairs)


@router.get("/payments/vnpay/ipn")
def ipn(request: Request, db=Depends(get_db)):
    try:
        fields = params(request.scope["query_string"])
        code = billing.receive(db, "vnpay", fields)
        db.commit()
    except ValueError:
        code = "97"
    except (SQLAlchemyError, GatewayUnavailable):
        db.rollback()
        code = "99"
    return {"RspCode": code, "Message": MESSAGES[code]}



async def read_fields(request: Request):
    body = bytearray()
    async for part in request.stream():
        if len(body) + len(part) > 8192:
            raise HTTPException(413, "payment_payload_too_large")
        body.extend(part)
    try:
        return params(bytes(body))
    except ValueError:
        raise HTTPException(400, "invalid_notification") from None


@router.post("/payments/mock/ipn")
def mock_ipn(fields=Depends(read_fields), db=Depends(get_db)):
    result = billing.receive(db, "mock", fields)
    db.commit()
    return JSONResponse({"code": result}, status_code=200 if result in {"00", "02"} else 400)


def page(request, key, code=None, *, reference=None):
    lang = "en" if request.headers.get("accept-language", "").lower().startswith("en") else "vi"
    text = billing.TEXT[lang]
    title = escape(text["live"] if mode() == "live" else text["test"])
    controls = ""
    if code:
        buttons = "".join(f'<button name="action" value="{name}">{escape(text[label])}</button>'
                          for name, label in (("paid", "paid"), ("failed", "failed"), ("cancelled", "cancelled"),
                                              ("expired", "timeout"), ("repeat", "repeat"), ("delayed", "delayed")))
        controls = f'<form method="post" action="/api/payments/mock/{code}">{buttons}</form>'
    origin = next((host.rstrip("/") for host in settings.allowed_origins
                   if host.startswith(("http://", "https://"))), "")
    if reference and re.fullmatch("[a-f0-9]{32}", reference):
        target = escape(origin + "/payments/result/" + reference, quote=True)
        label = text["wallet_recheck" if key == "returned" else "back_web"]
        controls += f'<p><a class="recheck" href="{target}">{escape(label)}</a></p>'
        controls += f'<p><a href="senpaiai://payments?order={reference}">{escape(text["back_app"])}</a></p>'
    return HTMLResponse(f"""<!doctype html><html lang="{lang}"><meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1"><title>{title}</title>
        <style>:root{{color-scheme:light dark;--bg:Canvas;--text:CanvasText;--border:GrayText;--primary:LinkText}}
        body{{background:var(--bg);color:var(--text);font:1rem/1.6 system-ui;margin:8vh auto;padding:1rem;max-width:28rem}}
        h1{{font-size:1.4rem}}form{{display:grid;gap:.75rem}}
        .recheck{{display:inline-block;color:var(--primary);font-weight:600}}
        button,.recheck{{font:inherit;border:1px solid var(--border);border-radius:.75rem;padding:.7rem;cursor:pointer}}
        .recheck:focus-visible,button:focus-visible{{outline:3px solid var(--primary)}}</style>
        <main><h1>{title}</h1><p>{escape(text[key])}</p>{controls}</main></html>""")


@router.get("/payments/mode")
def payment_mode(user=Depends(get_current_active_user), db=Depends(get_db)):
    from ..services.payment_controls import guard
    summary = display(db)
    try:
        guard(db, user.id)
    except HTTPException:
        return {**summary, "can_checkout": False}
    return {**summary, "can_checkout": summary["payment_mode"] != "disabled"}


@router.get("/payments/momo/return")
def momo_return(request: Request, db=Depends(get_db)):
    # The browser can only link to an authenticated status screen. Do not echo signed query values.
    try:
        ref = params(request.scope["query_string"]).get("orderId")
        if ref and re.fullmatch("[a-f0-9]{32}", ref):
            return page(request, "returned", reference=ref)
    except ValueError:
        pass
    return page(request, "returned")


def ipn_quota(db=Depends(get_db)):
    # Admit requests before buffering/parsing even malformed bodies. Release the
    # rate-counter lock before taking the settlement lock.
    total = operations.count(db, "ipn")
    db.commit()
    if total > settings.payment_ipn_per_minute:
        raise HTTPException(429, "payment_rate_limit")


async def momo_body(request: Request, quota=Depends(ipn_quota)):
    if request.headers.get("content-type", "").partition(";")[0].strip().lower() != "application/json":
        raise HTTPException(415, "invalid_notification")
    buf = bytearray()
    async for chunk in request.stream():
        if len(buf) + len(chunk) > 8192:
            raise HTTPException(413, "payment_payload_too_large")
        buf.extend(chunk)
    try:
        data = json.loads(buf, object_pairs_hook=unique_fields)
    except (ValueError, RecursionError):
        raise HTTPException(400, "invalid_notification") from None
    if not isinstance(data, dict):
        raise HTTPException(400, "invalid_notification")
    return data


@router.post("/payments/momo/ipn")
def momo_ipn(request: Request, fields=Depends(momo_body), db=Depends(get_db)):
    provider = provider_id()
    if provider not in operations.MOMO:
        raise HTTPException(503, "payment_unavailable")
    adapter = gateway(provider)
    source = request.client.host if request.client else ""
    if adapter.ips and source not in adapter.ips:
        raise HTTPException(403, "invalid_source")
    result = billing.receive(db, provider, fields)
    if result == "97":
        operations.count(db, "invalid")
    db.commit()
    # Receipt ACK is independent of accepting a payment. Do not expose
    # order existence or signature validity to the sender.
    return Response(status_code=204)


@router.get("/payments/return")
def browser_return(request: Request, db=Depends(get_db)):
    # A valid return query can display a local outcome. Never pass it to the IPN handler.
    try:
        fields = params(request.scope["query_string"])
        signed = gateway("vnpay").verify(fields)
        order = db.get(m.AiOrder, signed.code)
        if (order and order.provider == "vnpay" and order.sandbox
                and (order.amount, order.currency) == (signed.amount, signed.currency)):
            if order.review:
                return page(request, "manual", reference=order.code)
            return page(request, "status_" + order.state, reference=order.code)
    except (GatewayUnavailable, KeyError, TypeError, ValueError):
        pass
    return page(request, "returned")


def mock_order(db, code):
    adapter = gateway("mock")
    ref, _, ticket = code.partition(".")
    order = db.get(m.AiOrder, ref) if re.fullmatch("[0-9a-f]{32}", ref) else None
    if not order or order.provider != "mock" or not order.sandbox or not order.user_id:
        raise HTTPException(404, "order_not_found")
    if not re.fullmatch("[0-9a-f]{128}", ticket) or not hmac.compare_digest(
            adapter.checkout(order, "").split(".")[-1], ticket):
        raise HTTPException(404, "order_not_found")
    return adapter, order


@router.get("/payments/mock/{code}")
def simulator(code: str, request: Request, db=Depends(get_db)):
    mock_order(db, code)
    return page(request, "simulator", code)


def deliver_later(factory, notice):
    time.sleep(6)
    with factory.begin() as db:
        billing.receive(db, "mock", notice)


@router.post("/payments/mock/{code}")
def simulate(code: str, request: Request, tasks: BackgroundTasks, fields=Depends(read_fields), db=Depends(get_db)):
    if request.headers.get("sec-fetch-site", "same-origin") != "same-origin":
        raise HTTPException(403, "forbidden")
    adapter, order = mock_order(db, code)
    state = fields.get("action")
    if set(fields) != {"action"} or state not in {"paid", "failed", "cancelled", "expired", "repeat", "delayed"}:
        raise HTTPException(400, "invalid_simulation")
    if state == "delayed":
        if reports.state_at(order, billing.utc_now()) != "pending":
            raise HTTPException(409, "order_not_pending")
        tasks.add_task(deliver_later, sessionmaker(bind=db.get_bind(), autoflush=False),
                       adapter.simulate(order, "paid"))
        return page(request, "returned", reference=order.code)
    if state == "repeat":
        state = adapter.query(order)
        if state not in {"paid", "failed", "cancelled", "expired"}:
            state = "paid"
    signed = adapter.simulate(order, state)
    result = billing.receive(db, "mock", signed)
    if fields["action"] == "repeat":
        billing.receive(db, "mock", signed)
    db.commit()
    return page(request, "done" if result in {"00", "02"} else "error", reference=order.code)


class PaymentAccount(Payload):
    account: Annotated[str, Field(min_length=1, max_length=254)]


@router.post("/admin/ai/payments/controls/lookup", dependencies=[Depends(limit_admin_reads)])
def lookup_account(body: PaymentAccount, admin=Depends(require_admin), db=Depends(get_db)):
    from ..services.payment_controls import lookup
    return lookup(db, body.account.strip())


class PaymentControls(Confirmed):
    request_id: UUID
    provider: Literal["momo", "momo_live", "mock", "vnpay"]
    version: Annotated[int, Field(strict=True, ge=0, lt=2147483647)]
    paused: Annotated[bool, Field(strict=True)]
    allowed: Annotated[list[Annotated[int, Field(strict=True, gt=0, le=2147483647)]], Field(max_length=500)]
    reason: Reason


@router.get("/admin/ai/payments/controls", dependencies=[Depends(limit_admin_reads)])
def payment_controls(admin=Depends(require_admin), db=Depends(get_db)):
    from ..services.payment_controls import policy
    return policy(db)


@router.put("/admin/ai/payments/controls", dependencies=[Depends(limit_admin_reads)])
def update_controls(body: PaymentControls, admin=Depends(require_admin), db=Depends(get_db)):
    from ..services.payment_controls import change
    result = change(db, admin.id, body)
    db.commit()
    return result


class Refund(Confirmed):
    amount: Annotated[int, Field(strict=True, gt=0, le=9_999_999_999)]
    reason: Reason
    request_key: Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{8,64}$")]


@router.post("/admin/ai/orders/{code}/refunds", dependencies=[Depends(limit_admin_reads)])
def refund(code: str, body: Refund, admin=Depends(require_admin), db=Depends(get_db)):
    if not re.fullmatch("[0-9a-f]{32}", code):
        raise HTTPException(404, "order_not_found")
    return billing.refund_order(db, admin.id, code, **body.model_dump())


OrderCode = Annotated[str, Path(pattern=r"^[a-f0-9]{32}$")]
PageSize = Annotated[int, Query(ge=1, le=100)]
Offset = Annotated[int, Query(ge=0, le=100_000)]
RequestKey = Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{8,64}$")]


class Agreement(Payload):
    accepted: bool = Field(strict=True)
    version: Annotated[str, Field(max_length=80)]
    language: Literal["vi", "en"]


class Purchase(Payload):
    agreement: Agreement
    package_code: Code
    version: Annotated[int, Field(strict=True, ge=1, le=2_147_483_647)]
    request_key: RequestKey | None = None


class Cancellation(Confirmed):
    reason: Reason


@router.get("/payments/publication")
def sales_information(response: Response):
    response.headers["Cache-Control"] = "no-store"
    return sales.publication()


@router.get("/payments/packages")
def sale_packages(user=Depends(get_current_active_user), db=Depends(get_db)):
    return reports.catalog(db, user.id)


@router.get("/payments/subscription")
def current_subscription(user=Depends(get_current_active_user), db=Depends(get_db)):
    return reports.membership(db, user.id)


class FreeReturn(Confirmed):
    key: Annotated[str, Field(strict=True, min_length=8, max_length=255)]


@router.post("/payments/subscription/return-to-free")
def accept_return(body: FreeReturn, user=Depends(get_current_active_user), db=Depends(get_db)):
    result = billing.confirm_free_return(db, user.id, body.key)
    db.commit()
    return result


@router.post("/payments/orders", status_code=201)
def purchase(body: Purchase, request: Request, user=Depends(get_current_active_user), db=Depends(get_db)):
    keys = request.headers.getlist("idempotency-key")
    if len(keys) > 1 or keys and body.request_key is not None and body.request_key != keys[0]:
        raise HTTPException(422, "ambiguous_order_key")
    key = keys[0] if keys else body.request_key
    if not key:
        raise HTTPException(422, "order_key_required")
    result = billing.create_order(db, user.id, body.package_code, body.version, key, agreement=body.agreement.model_dump(),
                                  client_ip=request.client.host if request.client else "127.0.0.1")
    db.commit()
    return result


@router.get("/payments/orders")
def my_orders(limit: PageSize = 20, offset: Offset = 0,
              user=Depends(get_current_active_user), db=Depends(get_db)):
    query = select(m.AiOrder).where(m.AiOrder.user_id == user.id)
    return reports.page(db, query, limit, offset)


class SupportRequest(Confirmed):
    request_key: RequestKey


@router.post("/payments/orders/{code}/support")
def check_purchase(code: OrderCode, body: SupportRequest, user=Depends(get_current_active_user), db=Depends(get_db)):
    return operations.support_check(db, user.id, code, body.request_key)


@router.get("/payments/orders/{code}")
def my_status(code: OrderCode, user=Depends(get_current_active_user), db=Depends(get_db)):
    order = billing.order_for(db, code, user.id)
    return {**reports.order_detail(db, order), **operations.existing_session(db, order)}


@router.post("/payments/orders/{code}/resume")
def resume(code: OrderCode, request: Request, user=Depends(get_current_active_user), db=Depends(get_db)):
    row = billing.order_for(db, code, user.id)
    if reports.state_at(row, billing.utc_now()) != "pending" or row.review or row.sandbox != (mode() != "live"):
        raise HTTPException(409, "order_not_pending")
    return billing.checkout(row, request.client.host if request.client else "127.0.0.1", db)


@router.post("/payments/orders/{code}/cancel")
def cancel(code: OrderCode, body: Cancellation, user=Depends(get_current_active_user), db=Depends(get_db)):
    row = billing.cancel_order(db, user.id, code, confirm=body.confirm, reason=body.reason)
    db.flush()
    result = reports.order_detail(db, row)
    db.commit()
    return result


# Every report shares the existing server-side admin session and per-admin minute window.
admin_reads = [Depends(limit_admin_reads)]


@router.get("/admin/ai/payments/monitor", dependencies=admin_reads)
def monitor(admin=Depends(require_admin), db=Depends(get_db)):
    from ..services.payment_controls import policy
    return {**operations.metrics(db, billing.utc_now()), "controls": policy(db)}


@router.get("/admin/ai/payments/reconciliation", dependencies=admin_reads)
def reconciliation(limit: PageSize = 30, offset: Offset = 0, admin=Depends(require_admin), db=Depends(get_db)):
    return operations.report(db, limit, offset)


@router.get("/admin/ai/payments/reconciliation.csv", dependencies=admin_reads)
def reconciliation_csv(admin=Depends(require_admin), db=Depends(get_db)):
    return Response(content=operations.export(db), media_type="text/csv",
                    headers={"Content-Disposition": 'attachment; filename="reconciliation.csv"',
                             "X-Content-Type-Options": "nosniff"})


@router.get("/admin/ai/orders", dependencies=admin_reads)
def all_orders(filters: reports.Filters = Depends(), limit: PageSize = 30, offset: Offset = 0,
               db=Depends(get_db)):
    return reports.page(db, filters.orders(), limit, offset, admin=True, now=filters.now)


@router.get("/admin/ai/orders/review", dependencies=admin_reads)
def review_queue(filters: reports.Filters = Depends(), limit: PageSize = 30, offset: Offset = 0,
                 db=Depends(get_db)):
    return reports.page(db, filters.orders(review=True), limit, offset, admin=True, now=filters.now)


@router.get("/admin/ai/orders/revenue", dependencies=admin_reads)
def revenue(filters: reports.Filters = Depends(), db=Depends(get_db)):
    return reports.revenue(db, filters)


@router.get("/admin/ai/orders/export.csv", dependencies=admin_reads)
def export_csv(filters: reports.Filters = Depends(), db=Depends(get_db)):
    return Response(content=reports.csv_orders(db, filters), media_type="text/csv",
                    headers={"Content-Disposition": 'attachment; filename="ai-orders.csv"',
                             "X-Content-Type-Options": "nosniff"})


@router.get("/admin/ai/orders/{code}", dependencies=admin_reads)
def admin_detail(code: OrderCode, event_limit: PageSize = 50, event_offset: Offset = 0,
                 db=Depends(get_db)):
    row = db.get(m.AiOrder, code)
    if not row or row.sandbox != (mode() != "live"):
        raise HTTPException(404, "order_not_found")
    return reports.order_detail(db, row, admin=True, event_limit=event_limit, event_offset=event_offset)
