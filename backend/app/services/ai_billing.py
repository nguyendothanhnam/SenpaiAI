"""Transactional payment orders. Public API callers pass the authenticated user's ID only."""

import asyncio
import calendar
import json
import logging
import re
import secrets
from types import SimpleNamespace
from datetime import datetime, timedelta
from pathlib import Path

from fastapi import HTTPException
from sqlalchemy import delete, func, or_, select, update

from ..core.auth import is_ai_admin, is_ai_admin_email
from ..core.config import settings
from ..models import database as m
from . import ai_packages as plans, sales_records as sales
from .admin_access import lock_access_changes
from .ai_packages import utc, utc_now, stamp
from .payment_gateways import gateway, GatewayUnavailable, mode, provider_id, status

logger = logging.getLogger(__name__)
TEXT = {lang: {key: value for key, value in json.loads((Path(__file__).parents[1] / "i18n" / lang / "payments.json").read_text("utf-8")).items() if isinstance(value, str)}
        for lang in ("vi", "en")}
OPEN = ("created", "pending")
RUNNING = ("scheduled", "active", "grace")
TRANSITIONS = {
    "created": {"pending", "paid", "expired", "cancelled"},
    "pending": {"paid", "failed", "cancelled", "expired"},
    "paid": {"partially_refunded", "refunded"},
    "partially_refunded": {"partially_refunded", "refunded"},
}


def event(db, order, kind, now, state=None):
    old = order.state
    if state and state not in OPEN and order.provider in ("momo", "momo_live"):
        task = db.get(m.PaymentCheck, order.code)
        if task:
            task.wallet_session = None
    if state:
        if state not in TRANSITIONS.get(old, set()):
            raise HTTPException(409, "invalid_order_transition")
        order.state = state
    db.add(m.AiOrderEvent(order_code=order.code, kind=kind, before=None if kind == "created" else old,
                          after=order.state, created_at=now))


def notice(db, sub, key, now):
    user = db.get(m.User, sub.user_id)
    messages = TEXT.get(user.ui_language, TEXT["vi"])
    origin = db.get(m.AiOrder, sub.order_code) if sub.order_code else None
    sandbox = origin.sandbox if origin else mode() != "live"
    dedupe = f"plan:{sub.id}:{key}:{stamp(sub.ends_at)}"
    if db.scalar(select(m.Notification.id).where(m.Notification.dedupe_key == dedupe)):
        return
    db.add(m.Notification(user_id=user.id, type="ai_subscription", title=messages["title" if sandbox else "live_title"],
                          body=messages[key].format(plan=sub.package_code), url="/settings",
                          dedupe_key=dedupe,
                          data={"event": key, "package": sub.package_code, "sandbox": sandbox}, created_at=now))


def free_return(db, uid, now):
    """Find the first natural fallback, including contiguous terms and grace."""
    code = plans.default_code(db)
    versions = plans.EffectiveVersions(db, now)
    base = versions.latest.get(code)
    if not base or base[1].price_vnd or base[1].for_sale:
        return None
    row = m.AiPackageAssignment
    periods = db.scalars(select(row).where(row.user_id == uid, or_(row.ends_at.is_(None), row.ends_at > now))
                         .order_by(row.starts_at, row.id)).all()
    end = now
    period = None
    for assignment in periods:
        if utc(assignment.starts_at) > end:
            break
        if not versions.pick(assignment):
            continue
        if assignment.ends_at is None:
            return None
        if utc(assignment.ends_at) > end:
            period, end = assignment, utc(assignment.ends_at)
    if period is None:
        return None
    # Server-owned key binds consent to the precise entitlement and fallback in this account.
    key = f"ai:return:{uid}:{period.id}:{code}:{base[1].number}:{stamp(end)}"
    existing = db.scalar(select(m.Notification.id).where(m.Notification.dedupe_key == key))
    return {"effective_at": stamp(end), "package_code": code, "key": key, "confirmed": existing is not None}


def confirm_free_return(db, uid, expected):
    lock_access_changes(db)
    now = utc_now()
    user = db.get(m.User, uid, populate_existing=True)
    if not user or not user.is_active or is_ai_admin_email(user.email):
        raise HTTPException(403, "forbidden")
    pair = plans.effective_policy(db, uid, now)
    result = free_return(db, uid, now)
    if not result or result["key"] != expected or not pair[0] or result["package_code"] == pair[0].code:
        raise HTTPException(409, "subscription_changed")
    if result["confirmed"]:
        return result

    # Billing never auto-renews. Keep the settlement, queue and assignment dates intact.
    messages = TEXT.get(user.ui_language, TEXT["vi"])
    code, deadline = result["package_code"], result["effective_at"]
    db.add(m.Notification(user_id=uid, type="ai_subscription", title=messages["title" if mode() != "live" else "live_title"],
                          body=messages["free_return"].format(date=utc(datetime.fromisoformat(deadline)).strftime("%d/%m/%Y %H:%M UTC")),
                          url="/ai-plan",
                          dedupe_key=expected, data={"event": "free_return", "package": code,
                          "effective_at": deadline, "sandbox": mode() != "live"}, created_at=now))
    plans._record(db, uid, "ai_subscription_free_return", {"package_code": pair[0].code},
                  {"package_code": code, "effective_at": deadline}, target=uid, reason="return_at_expiry")
    db.flush()
    return {**result, "confirmed": True}


def term_end(start, version):
    if version.term_unit == "day":
        return start + timedelta(days=version.term_count)
    year, month = divmod(start.year * 12 + start.month - 1 + version.term_count, 12)
    return start.replace(year=year, month=month + 1,
                         day=min(start.day, calendar.monthrange(year, month + 1)[1]))


def expire_order(db, order, now):
    if order.state in OPEN and utc(order.expires_at) <= now:
        event(db, order, "timeout", now, "expired")
        db.flush()


def order_for(db, code, user_id):
    order = db.scalar(select(m.AiOrder).where(m.AiOrder.code == code, m.AiOrder.user_id == user_id, m.AiOrder.sandbox.is_(mode() != "live"))
                      .execution_options(populate_existing=True))
    if not order or user_id is None:
        raise HTTPException(404, "order_not_found")
    return order


def cancel_order(db, user_id, code, *, confirm, reason, now=None):
    if confirm is not True or not isinstance(reason, str) or not reason.strip() or len(reason) > 500:
        raise HTTPException(422, "confirmation_required")
    lock_access_changes(db)
    order = order_for(db, code, user_id)
    now = now or utc_now()
    expire_order(db, order, now)
    if order.state == "cancelled":
        return order
    if order.state not in OPEN:
        raise HTTPException(409, "order_not_pending")
    before = order.state
    event(db, order, "user_cancel", now, "cancelled")
    plans._record(db, user_id, "ai_order_cancel", {"code": code, "state": before}, {"code": code, "state": order.state},
                  target=user_id, reason=reason.strip())
    return order


def create_order(db, user_id, package_code, version, request_key, *, agreement, client_ip="127.0.0.1", now=None):
    """Caller owns commit/rollback. Replays return their original order, including terminal orders."""
    if (not isinstance(request_key, str) or not isinstance(package_code, str)
            or not re.fullmatch("[a-zA-Z0-9_-]{8,64}", request_key) or type(version) is not int
            or version < 1 or version > 2147483647 or not re.fullmatch("[a-z][a-z0-9-]{0,31}", package_code)):
        raise HTTPException(422, "invalid_order")
    from .momo_gateway import contains_credentials
    if contains_credentials(request_key):
        raise HTTPException(422, "invalid_order")
    lock_access_changes(db)
    now = now or utc_now()
    user = db.get(m.User, user_id, populate_existing=True)
    if not user or not user.is_active or is_ai_admin_email(user.email):
        raise HTTPException(403, "forbidden")
    replay = db.get(m.AiOrderRequest, (user_id, request_key))
    if replay:
        order = order_for(db, replay.order_code, user_id)
        if (order.package_code, order.version) != (package_code, version):
            raise HTTPException(409, "order_key_conflict")
        previous = db.get(m.OrderRecord, order.code)
        if order.state in OPEN and (not previous or not previous.accepted_at):
            raise HTTPException(409, "missing_agreement")
        expire_order(db, order, now)
        return checkout(order, client_ip, db)
    content = sales.accepts(agreement)
    count = db.scalar(select(func.count()).select_from(m.AiOrderRequest).where(
        m.AiOrderRequest.user_id == user_id, m.AiOrderRequest.created_at > now - timedelta(minutes=1)))
    if count >= settings.payment_orders_per_minute:
        raise HTTPException(429, "order_rate_limit")
    from .payment_controls import guard
    guard(db, user_id)
    plans.apply_due(db, now)
    package = plans.get_package(db, package_code)
    plan = plans.current_row(db, package_code)
    if (not package.enabled or not plan or not plan.for_sale or plan.number != version
            or plan.withdrawn_at or not plan.activated_at or not 0 <= plan.price_vnd <= 9_999_999_999):
        raise HTTPException(409, "plan_not_for_sale")
    order = db.scalar(select(m.AiOrder).where(m.AiOrder.user_id == user_id,
                      m.AiOrder.package_code == package_code, m.AiOrder.state.in_(OPEN)).with_for_update())
    if order:
        expire_order(db, order, now)
        if order.state not in OPEN:
            order = None
        elif order.version != version:
            raise HTTPException(409, "pending_order_other_version")
    if order and (order.sandbox != (mode() != "live") or order.provider != provider_id()):
        raise HTTPException(409, "pending_order_other_provider")
    if order:
        record = db.get(m.OrderRecord, order.code)
        if not record or not record.accepted_at or record.policy_version != content["version"]:
            raise HTTPException(409, "pending_order_other_agreement")
    if not order:
        if status() == "disabled":
            raise GatewayUnavailable()
        if plan.price_vnd:
            from .payment_operations import check_limits
            check_limits(db, user_id, plan.price_vnd, now)
        if settings.payment_provider == "momo" and plan.price_vnd and plan.price_vnd < 1000:
            raise GatewayUnavailable()
        order = m.AiOrder(code=secrets.token_hex(16), user_id=user_id, version=version, package_code=package_code,
                          request_key=request_key, amount=plan.price_vnd, currency="VND", state="created",
                          created_at=now, expires_at=now + timedelta(minutes=settings.payment_ttl_minutes),
                          provider=provider_id() if plan.price_vnd else "free", sandbox=mode() != "live")
        db.add(order)
        db.flush()
        sales.capture(db, order, user, agreement, content, now)
        if order.provider in ("momo", "momo_live", "mock"):
            db.add(m.PaymentCheck(order_code=order.code, next_check=now + timedelta(minutes=2)))
        event(db, order, "created", now)
        if order.amount:
            event(db, order, "checkout", now, "pending")
        else:
            activate(db, order, now)
    db.add(m.AiOrderRequest(user_id=user_id, request_key=request_key, order_code=order.code, created_at=now))
    db.flush()
    return checkout(order, client_ip, db)


def checkout(order, client_ip, db=None):
    # Pending orders retain their original provider. A configuration switch cannot re-route them.
    url = None
    wallet = {}
    if order.state == "pending":
        if db is not None:
            from .payment_controls import guard
            guard(db, order.user_id)
            if order.amount > settings.payment_limit_vnd:
                raise HTTPException(409, "payment_limit_exceeded")
            receipt = db.get(m.OrderRecord, order.code)
            if not receipt or not receipt.accepted_at:
                raise HTTPException(409, "missing_agreement")
        if order.sandbox != (mode() != "live") or status() == "disabled":
            raise GatewayUnavailable()
        adapter = gateway(order.provider)
        if order.provider in ("momo", "momo_live"):
            from .payment_operations import open_session
            from .momo_session import present
            session = open_session(db, order, adapter)
            if session:
                wallet = present(session)
                url = wallet["redirect"]
        else:
            url = adapter.checkout(order, client_ip)
    return {"code": order.code, "amount": order.amount, "currency": order.currency,
            "sandbox": order.sandbox, "mode": mode(), "provider": order.provider,
            "state": order.state, "expires_at": stamp(order.expires_at), "redirect": url, **wallet}


def queue(db, uid, now):
    row = m.AiSubscription
    return list(db.scalars(select(row).where(row.user_id == uid, row.source != "admin",
                row.state.in_(RUNNING), row.ends_at > now).order_by(row.starts_at, row.id).with_for_update()))


def move_window(db, sub, start, end, now):
    grace = utc(sub.grace_until) - utc(sub.ends_at)
    sub.starts_at, sub.ends_at, sub.grace_until = start, end, end + grace
    sub.state = "scheduled" if start > now else "active"
    assignment = db.get(m.AiPackageAssignment, sub.assignment_id)
    assignment.starts_at, assignment.ends_at = start, sub.grace_until
    event(db, db.get(m.AiOrder, sub.order_code), "rescheduled", now)


def purchase_window(db, items, version, now):
    """Same version-ordering rule for a read-only quote and actual payment."""
    start, parent = now, None
    for item in items:
        if item.package_code == version.package_code:
            parent = item.id
        elif plans.get_version(db, item.package_code, item.version).tier < version.tier:
            break
        start = utc(item.ends_at)
    return start, term_end(start, version), parent


def activate(db, order, now):
    version = plans.get_version(db, order.package_code, order.version)
    uid = order.user_id
    event(db, order, "free_grant" if not order.amount else "payment_confirmed", now, "paid")
    order.paid_at = now
    sales.issued(db, order, now)
    db.flush()
    items = queue(db, uid, now)
    # A new purchase supersedes grace. Do not let an old grace window mask a shorter plan later.
    for previous in db.scalars(select(m.AiSubscription).where(
            m.AiSubscription.user_id == uid, m.AiSubscription.source != "admin",
            m.AiSubscription.state.in_(RUNNING), m.AiSubscription.ends_at <= now,
            m.AiSubscription.grace_until > now).with_for_update()):
        previous.grace_until, previous.state = now, "expired"
        db.get(m.AiPackageAssignment, previous.assignment_id).ends_at = now
        event(db, db.get(m.AiOrder, previous.order_code), "grace_replaced", now)
    start, end, parent = purchase_window(db, items, version, now)
    cursor = end
    for item in items:
        if utc(item.ends_at) > start:
            remaining = utc(item.ends_at) - max(start, utc(item.starts_at))
            move_window(db, item, cursor, cursor + remaining, now)
            cursor += remaining
    grace = end + timedelta(hours=settings.subscription_grace_hours)
    source = "paid" if order.amount else "free"
    assignment = m.AiPackageAssignment(user_id=uid, package_code=order.package_code, pinned_version=order.version,
                                        starts_at=start, ends_at=grace, source=source, reason=source)
    db.add(assignment)
    db.flush()
    sub = m.AiSubscription(user_id=uid, package_code=order.package_code, version=order.version,
                           starts_at=start, ends_at=end, grace_until=grace, assignment_id=assignment.id,
                           order_code=order.code, renewed_from=parent, source=source,
                           state="active" if start == now else "scheduled")
    db.add(sub)
    db.flush()
    event(db, order, "subscription_" + sub.state, now)
    plans._record(db, None, "ai_subscription_granted", None,
                  {"order": order.code, "package_code": order.package_code, "version": order.version,
                   "starts_at": stamp(start), "ends_at": stamp(end), "source": source}, target=uid)
    notice(db, sub, sub.state, now)


def receive(db, provider, fields, now=None):
    """Acknowledge only after the caller commits. No raw gateway input is persisted."""
    try:
        data = gateway(provider).verify(fields)
    except (ValueError, KeyError, TypeError):
        if provider in ("momo", "momo_live"):
            return "97"
        raw = fields.get("code" if provider == "mock" else "vnp_TxnRef", "")
        if isinstance(raw, str) and re.fullmatch("[a-f0-9]{32}", raw):
            order = db.get(m.AiOrder, raw, with_for_update=True, populate_existing=True)
            if order and order.provider == provider:
                event(db, order, "invalid_signature_or_format", now or utc_now())
        return "97"
    lock_access_changes(db)
    now = now or utc_now()
    order = db.get(m.AiOrder, data.code, with_for_update=True, populate_existing=True)
    if not order and provider in ("momo", "momo_live"):
        from .payment_operations import unmatched
        return "00" if unmatched(db, provider, data, fields, now) else "01"
    if not order or order.provider != provider or order.sandbox != (provider != "momo_live") or not order.amount:
        return "01"
    if provider in ("momo", "momo_live"):
        from .momo_gateway import matches_order
        from .payment_operations import validate_time, mark
        task = db.get(m.PaymentCheck, order.code)
        if not task or not matches_order(fields, order.code, task.checkout_attempted):
            return "97"
        if not validate_time(order, fields, now):
            if data.state == "paid" and order.state in OPEN:
                mark(db, order, "gateway_review", data.amount)
            return "97"
        if data.state != "paid" and order.state not in OPEN:
            return "02"
        if (data.amount, data.currency) != (order.amount, order.currency):
            if task.issue != "amount_or_currency_mismatch":
                event(db, order, "amount_or_currency_mismatch", now)
            mark(db, order, "amount_or_currency_mismatch", data.amount)
            return "04"
        if (data.state == "paid" and order.state in OPEN and utc(order.expires_at) > now
                and fields["responseTime"] >= int(utc(order.expires_at).timestamp()*1000)):
            mark(db, order, "late_payment", data.amount)
            return "00"
        if data.transaction != "0" and task.observed_txn and task.observed_txn != data.transaction:
            if data.state == "paid" and order.state not in OPEN and order.state not in {"paid", "refunded", "partially_refunded"}:
                mark(db, order, "unexpected_payment", data.amount)
                return "99"
            if not order.review:
                event(db, order, "transaction_conflict", now)
            mark(db, order, "transaction_conflict", data.amount)
            return "99"
        if data.transaction != "0":
            task.observed_txn = data.transaction
        if data.state in {"pending", "review"}:
            if data.state == "review" and order.state in OPEN and not order.review:
                mark(db, order, "gateway_review", data.amount)
                event(db, order, "gateway_review", now)
            return "00"
    if provider not in ("momo", "momo_live"):
        event(db, order, "notification", now)
    if (data.amount, data.currency) != (order.amount, order.currency):
        if data.state == "paid":
            order.review = "amount_or_currency_mismatch"
        event(db, order, "invalid_amount_or_currency", now)
        return "04"
    return settle(db, provider, data, order, now, signed=True)


def settle(db, provider, data, order, now, *, signed):
    """Shared by IPN and authenticated order query. Caller holds the access and order locks."""
    expire_order(db, order, now)
    # VNPAY may use transaction number 0 on unsuccessful attempts.
    txn = data.transaction if data.transaction != "0" else "failed-" + order.code
    existing = db.scalar(select(m.AiPayment).where(m.AiPayment.provider == provider, m.AiPayment.transaction_id == txn))
    if existing:
        if existing.order_code != order.code or existing.state != data.state:
            if order.review != "transaction_conflict":
                order.review = "transaction_conflict"
                event(db, order, "transaction_conflict", now)
            return "99"
        if provider not in ("momo", "momo_live"):
            event(db, order, "duplicate", now)
        return "02"
    if provider in ("momo", "momo_live"):
        event(db, order, "notification" if signed else "query_confirmed", now)
    payment = m.AiPayment(order_code=order.code, provider=provider, transaction_id=txn, amount=data.amount,
                          currency=data.currency, state=data.state, signature_valid=signed, created_at=now,
                          summary={"outcome": data.state, "sandbox": mode() != "live"})
    db.add(payment)
    db.flush()
    if data.state == "paid":
        blocked = {"transaction_conflict", "missing_gateway_payment"}
        if provider in ("momo", "momo_live"):
            blocked.update(("amount_or_currency_mismatch", "late_payment"))
        if order.state != "pending" or not order.user_id or order.review in blocked:
            if order.state != "pending":
                order.review = "late_payment" if order.state == "expired" else "unexpected_payment"
            event(db, order, order.review, now)
        else:
            if order.review in {"amount_or_currency_mismatch", "gateway_review", "missing_local_payment", "payment_support"}:
                task = db.get(m.PaymentCheck, order.code)
                if task:
                    task.issue = None
                order.review = None
            activate(db, order, now)
            receipt = db.get(m.OrderRecord, order.code)
            if receipt and receipt.support_status:
                receipt.support_status = db.scalar(select(m.AiSubscription.state).where(
                    m.AiSubscription.order_code == order.code))
    elif data.state == "review":
        order.review = "gateway_review"
        event(db, order, order.review, now)
    elif order.state == "pending":
        event(db, order, "gateway_result", now, data.state)
    return "00"


def revoke(db, order, now):
    sub = db.scalar(select(m.AiSubscription).where(m.AiSubscription.order_code == order.code))
    if not sub or not sub.user_id:
        return
    before = {"order": order.code, "state": sub.state, "starts_at": stamp(sub.starts_at), "ends_at": stamp(sub.ends_at)}
    sub.state = "revoked"
    db.flush()
    assignment = db.get(m.AiPackageAssignment, sub.assignment_id)
    if assignment and utc(assignment.starts_at) < now:
        assignment.ends_at = min(now, utc(assignment.ends_at))
    elif assignment:
        sub.assignment_id = None
        db.flush()
        db.delete(assignment)
    cursor = max(now, utc(sub.starts_at))
    for item in queue(db, sub.user_id, now):
        if utc(item.starts_at) < cursor:
            continue
        duration = utc(item.ends_at) - utc(item.starts_at)
        move_window(db, item, cursor, cursor + duration, now)
        cursor += duration
    plans._record(db, None, "ai_subscription_revoked", before,
                  {"order": order.code, "state": sub.state, "revoked_at": stamp(now)},
                  target=sub.user_id, reason="full_refund")
    event(db, order, "subscription_revoked", now)
    notice(db, sub, "revoked", now)


def refund_order(db, actor_id, code, amount, reason, confirm, request_key):
    """Admin endpoint only. Persist the intent BEFORE the external call, never retry an uncertain debit."""
    if (confirm is not True or not isinstance(reason, str) or not reason.strip() or len(reason) > 500
            or type(amount) is not int or amount < 1 or not isinstance(request_key, str)
            or not re.fullmatch("[a-zA-Z0-9_-]{8,64}", request_key)):
        raise HTTPException(422, "invalid_refund")
    from .momo_gateway import contains_credentials
    if contains_credentials(reason) or contains_credentials(request_key):
        raise HTTPException(422, "invalid_refund")
    lock_access_changes(db)
    if not (actor := db.get(m.User, actor_id, populate_existing=True)) or not is_ai_admin(actor):
        raise HTTPException(403, "forbidden")
    previous = db.scalar(select(m.AiRefund).where(m.AiRefund.request_key == request_key))
    if previous:
        origin = db.get(m.AiOrder, previous.order_code)
        if not origin or origin.sandbox != (mode() != "live") or origin.provider != provider_id():
            raise HTTPException(409, "refund_key_conflict")
        if (previous.order_code, previous.amount, previous.reason) != (code, amount, reason.strip()):
            raise HTTPException(409, "refund_key_conflict")
        return {"id": previous.id, "state": previous.state, "sandbox": mode() != "live"}
    order = db.get(m.AiOrder, code, with_for_update=True, populate_existing=True)
    if (not order or order.sandbox != (mode() != "live") or order.provider != provider_id()
            or order.state not in {"paid", "partially_refunded"} or not order.amount):
        raise HTTPException(409, "refund_unavailable")
    refunds = db.scalars(select(m.AiRefund).where(m.AiRefund.order_code == code)).all()
    total = sum(r.amount for r in refunds if r.state == "succeeded")
    if amount > order.amount - total or order.review or any(r.state in {"pending", "review"} for r in refunds):
        raise HTTPException(409, "refund_unavailable")
    if order.provider in ("momo", "momo_live") and not 1000 <= amount <= 50_000_000:
        raise HTTPException(422, "invalid_refund")
    adapter = gateway(order.provider)
    payment = db.scalar(select(m.AiPayment).where(m.AiPayment.order_code == code, m.AiPayment.state == "paid"))
    if not payment:
        raise HTTPException(409, "missing_payment")
    txn = payment.transaction_id
    now, rid = utc_now(), secrets.token_hex(16)
    refund = m.AiRefund(id=rid, order_code=code, request_key=request_key, amount=amount, reason=reason.strip(),
                        actor_id=actor_id, state="pending", created_at=now)
    db.add(refund)
    event(db, order, "refund_requested", now)
    before = {"order": code, "state": order.state, "refunded": total}
    plans._record(db, actor_id, "ai_refund_requested", before, {**before, "refund": rid, "amount": amount,
                  "status": "pending"}, target=order.user_id, reason=refund.reason)
    debit = SimpleNamespace(id=rid, amount=amount)
    original = SimpleNamespace(code=code, amount=order.amount)
    db.commit()
    try:
        result = adapter.refund(original, txn, debit)
    except GatewayUnavailable:
        result = "review"
    lock_access_changes(db)
    from .payment_operations import record
    record(db, adapter)
    refund = db.get(m.AiRefund, rid, with_for_update=True, populate_existing=True)
    order = db.get(m.AiOrder, code, with_for_update=True, populate_existing=True)
    now = utc_now()
    if refund.state != "pending":
        return {"id": rid, "state": refund.state, "sandbox": mode() != "live"}
    if result not in {"succeeded", "failed", "review"}:
        result = "review"
    refund.state = result
    if order.provider in ("momo", "momo_live"):
        db.get(m.PaymentCheck, code).next_check = now + timedelta(minutes=2)
    if result == "succeeded":
        refund.settled_at = now
        total += amount
        event(db, order, "refund_settled", now, "refunded" if total == order.amount else "partially_refunded")
        if total == order.amount:
            revoke(db, order, now)
    else:
        if result == "review":
            order.review = "refund_uncertain"
        event(db, order, "refund_" + result, now)
    plans._record(db, refund.actor_id, "ai_refund_result", before, {"order": code, "state": order.state,
                  "refunded": total, "refund": rid, "status": result}, target=order.user_id, reason=refund.reason)
    db.commit()
    return {"id": rid, "state": result, "sandbox": mode() != "live"}


def tick(db, now=None):
    lock_access_changes(db)
    now = now or utc_now()
    for order in db.scalars(select(m.AiOrder).where(m.AiOrder.state.in_(OPEN),
                            m.AiOrder.expires_at <= now).limit(500).with_for_update()):
        expire_order(db, order, now)
    row = m.AiSubscription
    for sub in db.scalars(select(row).where(row.state.in_(RUNNING), row.user_id.is_not(None),
                          or_((row.state == "scheduled") & (row.starts_at <= now),
                              (row.state == "active") & (row.ends_at <= now + timedelta(days=7)),
                              (row.state == "grace") & (row.grace_until <= now))).with_for_update()):
        end = utc(sub.ends_at)
        if end and now >= end:
            state = "grace" if sub.grace_until and now < utc(sub.grace_until) else "expired"
        elif utc(sub.starts_at) <= now:
            state = "active"
        else:
            continue
        if state != sub.state:
            sub.state = state
            if sub.order_code:
                event(db, db.get(m.AiOrder, sub.order_code), "subscription_" + state, now)
                notice(db, sub, state, now)
        if sub.order_code and state == "active" and end and end <= now + timedelta(days=7):
            key = "day" if end <= now + timedelta(days=1) else "week"
            notice(db, sub, key, now)
    for refund in db.scalars(select(m.AiRefund).where(m.AiRefund.state == "pending",
                              m.AiRefund.created_at < now - timedelta(minutes=10)).with_for_update()):
        refund.state = "review"
        order = db.get(m.AiOrder, refund.order_code)
        order.review = "refund_uncertain"
        event(db, order, order.review, now)
        plans._record(db, None, "ai_refund_timeout", {"refund": refund.id, "state": "pending"},
                      {"refund": refund.id, "state": "review", "order": order.code},
                      target=order.user_id, reason="gateway_confirmation_timeout")


def run_tick(factory):
    with factory.begin() as db:
        tick(db)
        sales.maintenance(db, utc_now())


async def reconciliation_loop(factory):
    from .payment_operations import reconcile
    while True:
        try:
            await asyncio.to_thread(reconcile, factory)
        except Exception:
            logger.warning("payment_reconciliation_failed")
        await asyncio.sleep(60)


async def billing_loop(factory):
    worker = asyncio.create_task(reconciliation_loop(factory))
    try:
        await subscription_loop(factory)
    finally:
        worker.cancel()
        await asyncio.gather(worker, return_exceptions=True)


async def subscription_loop(factory):
    while True:
        try:
            await asyncio.to_thread(run_tick, factory)
        except Exception:
            logger.warning("billing_tick_failed")
        await asyncio.sleep(60)


def anonymize(db, user_id):
    # The account-delete transaction already holds the access guard.
    now = utc_now()
    for order in db.scalars(select(m.AiOrder).where(m.AiOrder.user_id == user_id).with_for_update()):
        event(db, order, "account_erased", now, "cancelled" if order.state in OPEN else None)
        record = db.get(m.OrderRecord, order.code)
        if record:
            record.buyer = record.support_key = record.review_after = None
        order.user_id = order.request_key = None
    db.execute(delete(m.AiOrderRequest).where(m.AiOrderRequest.user_id == user_id))
    db.execute(update(m.AiSubscription).where(m.AiSubscription.user_id == user_id)
               .values(user_id=None, assignment_id=None, state="anonymized"))
    db.execute(update(m.AiRefund).where(m.AiRefund.actor_id == user_id).values(actor_id=None))
    db.flush()
