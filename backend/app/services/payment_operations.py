"""Per-order reconciliation, authenticated settlement and aggregate telemetry."""
import csv
from io import StringIO
from datetime import timedelta
from types import SimpleNamespace
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import union_all, literal, delete, func, select

from ..core.auth import is_ai_admin, AI_ADMIN_EMAIL
from ..core.config import settings
from ..models import database as m
from . import ai_billing as billing
from .admin_access import lock_access_changes
from .ai_packages import utc, stamp, utc_now
from .ai_usage import dialect_insert
from . import momo_session, payment_controls
from .momo_gateway import result_state, integer, order_fields as momo_info
from .payment_gateways import Notice, gateway, GatewayUnavailable, provider_id, display, mode

Order = m.AiOrder
Check = m.PaymentCheck
Metric = m.PaymentMetric
MOMO = ("momo", "momo_live")
SETTLED = ("paid", "partially_refunded", "refunded")


def check_limits(db, uid, amount, now):
    payment_controls.guard(db, uid)
    payment_controls.reserve_day(db, amount, now)
    # Caller serializes new orders. Reserve the full amount even on cancellation.
    local = now.astimezone(ZoneInfo(settings.app_timezone))
    start = local.replace(hour=0, minute=0, second=0, microsecond=0)
    total = db.scalar(select(func.sum(Order.amount)).where(
        Order.user_id == uid, Order.created_at >= start, Order.created_at < start + timedelta(days=1),
        Order.sandbox.is_(mode() != "live"))) or 0
    if amount > settings.payment_limit_vnd or amount + total > settings.payment_daily_limit_vnd:
        raise HTTPException(409, "payment_limit_exceeded")


def count(db, name, value=1):
    now = billing.utc_now()
    key = f"{provider_id()}:{name}:{now:%Y%m%d%H%M}"
    row = dialect_insert(db, Metric).values(bucket=key, total=value, created_at=now)
    db.execute(row.on_conflict_do_update(index_elements=["bucket"], set_={"total": Metric.total + value}))
    return db.scalar(select(Metric.total).where(Metric.bucket == key))


def record(db, adapter):
    if getattr(adapter, "calls", 0):
        count(db, "calls", adapter.calls)
        if adapter.failed:
            count(db, "errors", adapter.failed)


def validate_time(order, fields, now):
    # A late signed payment is evidence for review. Never extend a local deadline.
    timestamp = integer(fields, "responseTime")
    return int(utc(order.created_at).timestamp()*1000) - 120000 <= timestamp <= int(now.timestamp()*1000) + 120000


def open_session(db, order, adapter):
    # Commit before network I/O. Re-read access, deadline and state under the
    # same lock as cancellation, IPN and emergency changes on both sides of I/O.
    code = order.code
    lock_access_changes(db)
    db.refresh(order, with_for_update=True)
    payment_controls.guard(db, order.user_id)
    snapshot = SimpleNamespace(code=code, amount=order.amount, currency=order.currency)
    now = billing.utc_now()
    if order.state != "pending" or order.review or utc(order.expires_at) <= now:
        raise HTTPException(409, "order_not_pending")
    task = db.get(Check, code, populate_existing=True)
    if task.wallet_session:
        return momo_session.recover(adapter, code, task.wallet_session)
    if task.checkout_until and utc(task.checkout_until) > now:
        raise HTTPException(409, "checkout_in_progress")
    if task.checkout_until and not task.checkout_attempted:
        # A pre-0059 request had a different signed body. Never reissue it.
        raise HTTPException(409, "order_not_pending")
    task.checkout_attempted = True
    task.checkout_until = now + timedelta(minutes=3)
    db.commit()
    try:
        session = adapter.checkout(snapshot, None)
    except GatewayUnavailable:
        record(db, adapter)
        db.commit()
        raise
    lock_access_changes(db)
    db.refresh(order, with_for_update=True)
    record(db, adapter)
    if order.state != "pending" or order.review or utc(order.expires_at) <= billing.utc_now():
        db.commit()
        return None
    task = db.get(Check, code, populate_existing=True)
    task.wallet_session = momo_session.seal(adapter, code, session)
    db.commit()
    payment_controls.guard(db, order.user_id)
    db.refresh(order)
    if order.state != "pending" or order.review or utc(order.expires_at) <= billing.utc_now():
        return None
    return session


def existing_session(db, order):
    if (order.provider not in MOMO or order.state != "pending" or order.review
            or utc(order.expires_at) <= billing.utc_now() or order.amount > settings.payment_limit_vnd):
        return {}
    try:
        payment_controls.guard(db, order.user_id)
        if billing.status() == "disabled":
            return {}
        task = db.get(Check, order.code)
        if task and task.wallet_session:
            return momo_session.present(momo_session.recover(gateway(order.provider), order.code, task.wallet_session))
    except (GatewayUnavailable, HTTPException):
        pass
    return {}


def mark(db, order, issue, amount=None):
    task = db.get(Check, order.code)
    if task:
        task.wallet_session = None
        task.issue, task.gateway_amount = issue, amount
        task.next_check = min(utc(task.next_check), billing.utc_now() + timedelta(minutes=1))
    # Weak support or availability flags must never mask hard settlement evidence.
    critical = {"amount_or_currency_mismatch", "transaction_conflict", "late_payment", "unexpected_payment"}
    if issue in critical or not order.review:
        order.review = issue


def unmatched(db, provider, data, fields, now):
    # A valid partner IPN may refer to an order no longer present in the local ledger.
    if (data.state != "paid" or not data.amount
            or abs(integer(fields, "responseTime") - int(now.timestamp()*1000)) > 86_400_000):
        return False
    row = dialect_insert(db, m.UnmatchedPayment).values(
        provider=provider, order_code=data.code, amount=data.amount, created_at=now)
    db.execute(row.on_conflict_do_nothing(index_elements=["provider","order_code"]))
    return True


def metrics(db, now):
    recent = now - timedelta(hours=24)
    totals = {}
    rows = select(Metric.bucket, Metric.total).where(
        Metric.created_at >= recent, Metric.bucket.startswith(provider_id() + ":", autoescape=True))
    for key, value in db.execute(rows):
        kind = key.split(":")[1]
        totals[kind] = totals.get(kind, 0) + value
    stuck = db.scalar(select(func.count()).select_from(Order).where(
        Order.provider == provider_id(), Order.state == "pending", Order.expires_at > now,
        Order.created_at <= now - timedelta(minutes=settings.payment_stuck_minutes)))
    unmatched = db.scalar(select(func.count()).select_from(Order).where(
        Order.sandbox.is_(mode() != "live"), Order.review.is_not(None)))
    missing = m.UnmatchedPayment
    unmatched += db.scalar(select(func.count()).select_from(missing).where(missing.provider == provider_id()))
    calls = totals.get("calls", 0)
    errors = round(100 * totals.get("errors", 0) / calls, 2) if calls else 0
    values = {"rejected": totals.get("invalid", 0), "stuck": stuck, "discrepancies": unmatched,
              "error_percent": errors, "calls": calls}
    thresholds = {"rejected": settings.payment_alert_rejected, "stuck": settings.payment_alert_stuck,
                  "discrepancies": settings.payment_alert_discrepancies,
                  "error_percent": settings.payment_alert_error_percent}
    return {**display(db), **values, "alerts": [k for k, limit in thresholds.items() if values[k] >= limit]}


def notify_admins(db, now):
    lock_access_changes(db)
    db.execute(delete(Metric).where(Metric.created_at < now - timedelta(days=2)))
    alerts = metrics(db, now)["alerts"]
    if not alerts:
        return
    for user in db.scalars(select(m.User).where(func.lower(m.User.email) == AI_ADMIN_EMAIL.lower())):
        if not is_ai_admin(user):
            continue
        labels = billing.TEXT.get(user.ui_language, billing.TEXT["vi"])
        for kind in alerts:
            row = dialect_insert(db, m.Notification).values(
                user_id=user.id, type="ai_payment_alert", title=labels["payment_alert"], body=labels[kind],
                data={"event": kind}, url="/admin/ai/payments", created_at=now,
                dedupe_key=f"gateway:{provider_id()}:{kind}:{user.id}:{now:%Y%m%d%H}")
            db.execute(row.on_conflict_do_nothing(index_elements=["dedupe_key"]))


def compare(db, order, report, now):
    task = db.get(Check, order.code)
    state = result_state(report["resultCode"])
    amount = report.get("amount")
    paid = db.scalar(select(m.AiPayment).where(m.AiPayment.order_code == order.code, m.AiPayment.state == "paid"))
    issue = None
    if order.provider in MOMO:
        billing.expire_order(db, order, now)
    verified = report.get("_verified_query") == order.code and order.provider in MOMO
    metadata_matches = (verified and task.checkout_attempted
                        and report.get("extraData") == momo_info(order.code)["extraData"])
    # Legacy orders and settled IPNs can be reconciled by the original transaction ID.
    # A new grant always requires the opaque creation metadata as well.
    if verified and not metadata_matches and "extraData" in report and (state != "paid" or paid):
        issue = "gateway_review"
    elif order.state in SETTLED and state != "paid":
        issue = "missing_gateway_payment"
    elif (order.currency != "VND" or type(amount) is not int or amount != order.amount
          or report.get("currency", "VND") != order.currency):
        issue = "amount_or_currency_mismatch"
    elif state == "paid":
        txn = report.get("transId")
        valid_txn = type(txn) is int and 0 < txn < 2**63
        if not valid_txn:
            issue = "missing_local_payment"
        elif task.observed_txn and str(txn) != task.observed_txn:
            issue = "transaction_conflict"
        elif paid:
            if str(txn) != paid.transaction_id:
                issue = "transaction_conflict"
            elif order.state not in SETTLED:
                issue = order.review or "unexpected_payment"
        elif order.state != "pending":
            issue = "late_payment" if order.state == "expired" else "unexpected_payment"
        elif (not verified or not metadata_matches
              or not order.user_id or order.provider != provider_id() or order.sandbox != (mode() != "live")
              or order.review not in (None, "missing_local_payment", "payment_support")
              or report.get("refundTrans") not in (None, []) or not validate_time(order, report, now)):
            issue = order.review or "missing_local_payment"
        else:
            notice = Notice(order.code, str(txn), amount, order.currency, "paid")
            task.observed_txn = str(txn)
            billing.settle(db, order.provider, notice, order, now, signed=False)
            issue = order.review
    elif paid:
        issue = "missing_gateway_payment"
    elif state in ("expired", "cancelled", "failed") and order.state == "pending":
        billing.event(db, order, "query_result", now, state)
    elif state == "review":
        issue = "gateway_review"
    if not issue and state == "paid":
        reconciled = {row.id: row.amount for row in db.scalars(select(m.AiRefund).where(
            m.AiRefund.order_code == order.code, m.AiRefund.state == "succeeded"))}
        returned = report.get("refundTrans") or []
        if not isinstance(returned, list) or any(not isinstance(item, dict) for item in returned):
            issue = "refund_uncertain"
        else:
            settled = [item for item in returned if item.get("resultCode") == 0]
            if (len(settled) != len(reconciled)
                    or len({str(x.get("orderId")) for x in settled}) != len(settled) or
                    any(type(item.get("amount")) is not int or not isinstance(item.get("orderId"), str)
                        or reconciled.get(item["orderId"]) != item["amount"] for item in settled)):
                issue = "refund_uncertain"
    if issue:
        if task.issue != issue:
            billing.event(db, order, issue, now)
        mark(db, order, issue, amount if type(amount) is int and 0 <= amount < 2**63 else None)
    elif state == "paid" and order.review in {"missing_gateway_payment", "missing_local_payment"}:
        task.issue = order.review = None
    task.gateway_amount = amount if type(amount) is int and 0 <= amount < 2**63 else None
    task.outcome = state
    task.checked_at = now
    if order.state not in billing.OPEN or utc(order.expires_at) <= now:
        task.wallet_session = None
    soon = order.state == "pending" or order.review == "refund_uncertain"
    task.next_check = now + (timedelta(minutes=5) if soon else timedelta(days=1))


def reconcile(factory, now=None, batch=25):
    """Claim per order in short transactions. No database locks while waiting for MoMo."""
    now = now or billing.utc_now()
    provider = provider_id()
    with factory.begin() as db:
        notify_admins(db, now)
    if provider not in MOMO + ("mock",):
        return
    adapter = gateway(provider)
    if provider == "momo_live":
        try:
            adapter.healthcheck()
        finally:
            with factory.begin() as db:
                record(db, adapter)
    for _ in range(batch):
        with factory.begin() as db:
            lock_access_changes(db)
            order = db.scalar(select(Order).join(Check, Order.code == Check.order_code).where(
                Order.provider == provider, Check.next_check <= now, Order.amount > 0,
                Order.created_at < now - timedelta(minutes=1)).order_by(Check.next_check, Order.code).limit(1))
            if not order:
                break
            db.get(Check, order.code).next_check = now + timedelta(minutes=10)
            snapshot = SimpleNamespace(code=order.code, state=order.state, amount=order.amount, currency=order.currency)
        adapter.calls = adapter.failed = 0
        try:
            result = adapter.query(snapshot)
            if provider == "mock":
                result = {"amount": snapshot.amount, "resultCode": 0 if result in SETTLED else 1000,
                          "simulated": True}
        except GatewayUnavailable:
            with factory.begin() as db:
                record(db, adapter)
                task = db.get(Check, snapshot.code)
                task.outcome, task.checked_at = "unavailable", now
                task.gateway_amount = None
                order = db.get(Order, snapshot.code)
                if order.state in SETTLED and utc(order.created_at) < now - timedelta(days=1):
                    mark(db, order, "gateway_review")
            break
        with factory.begin() as db:
            lock_access_changes(db)
            order = db.get(Order, snapshot.code, with_for_update=True)
            record(db, adapter)
            if provider == "mock":
                task = db.get(Check, snapshot.code)
                task.outcome, task.checked_at = order.state, now
                task.next_check = now + timedelta(days=1)
            elif order.state != snapshot.state:
                # A callback or refund won while the query was in flight. Never
                # overwrite it with older evidence. Schedule a fresh observation.
                db.get(Check, snapshot.code).next_check = now + timedelta(minutes=2)
            else:
                compare(db, order, result, max(now, billing.utc_now()))
    with factory.begin() as db:
        notify_admins(db, now)


def report(db, limit, offset):
    orphan = m.UnmatchedPayment
    local = select(Order.code.label("order"), Order.amount, Order.state, Check.gateway_amount,
                   Check.checked_at.label("checked"), Check.outcome.label("result"), Order.review.label("issue"),
                   Order.created_at.label("created")).outerjoin(Check, Order.code == Check.order_code).where(
                       Order.sandbox.is_(mode() != "live"))
    missing = select(orphan.order_code, literal(None), literal("missing"), orphan.amount, orphan.created_at,
                     literal("paid"), literal("missing_local_payment"), orphan.created_at).where(
                         orphan.provider == provider_id())
    queue = union_all(local, missing).subquery()
    rows = db.execute(select(queue).order_by(queue.c.issue.is_(None), queue.c.created.desc(), queue.c.order)
                      .limit(limit+1).offset(offset)).mappings().all()
    return {"items": [{"order": row.order, "amount": row.amount, "state": row.state,
                       "gateway_amount": row.gateway_amount, "checked": stamp(row.checked),
                       "result": row.result, "issue": row.issue}
                      for row in rows[:limit]], "more": len(rows) > limit}


def export(db):
    results = report(db, 50000, 0)
    if results["more"]:
        raise HTTPException(422, "narrow_export_range")
    output = StringIO()
    output.write(chr(0xfeff))
    writer = csv.writer(output)
    keys = ["order", "amount", "state", "gateway_amount", "checked", "result", "issue"]
    writer.writerow(keys)
    for row in results["items"]:
        writer.writerow("'" + str(row[key]) if str(row[key]).lstrip().startswith(("=", "@", "-", "+"))
                        else row[key] for key in keys)
    return output.getvalue()


def support_check(db, uid, code, key):
    # A durable claim survives retries. Never hold an order lock across network I/O.
    now = billing.utc_now()
    lock_access_changes(db)
    order = billing.order_for(db, code, uid)
    if not order.amount:
        raise HTTPException(409, "support_unavailable")
    record_row = db.get(m.OrderRecord, code, with_for_update=True, populate_existing=True)
    if not record_row:
        raise HTTPException(409, "support_unavailable")
    if record_row.support_key == key or record_row.support_status == "review":
        return {"status": record_row.support_status, "order": code}
    if record_row.support_at and utc(record_row.support_at) + timedelta(minutes=2) > now:
        raise HTTPException(429, "support_cooldown")
    record_row.support_key = key
    record_row.support_at = now
    record_row.support_status = "pending"
    snapshot = SimpleNamespace(code=code, amount=order.amount, currency=order.currency, state=order.state,
                               created_at=order.created_at, provider=order.provider)
    billing.event(db, order, "support_requested", now)
    db.commit()
    adapter = None
    report = None
    try:
        # Never send an older order to a newly configured merchant.
        adapter = gateway(snapshot.provider)
        result = adapter.query(snapshot)
        if isinstance(result, dict):
            report = result
            remote = result_state(result["resultCode"])
        else:
            if snapshot.provider == "vnpay":
                remote = "paid" if result == "00" else "review"
            else:
                remote = "paid" if result in SETTLED else "pending" if result == "pending" else "review"
    except GatewayUnavailable:
        remote = "unavailable"
    lock_access_changes(db)
    order = billing.order_for(db, code, uid)
    task = db.get(Check, code)
    row = db.get(m.OrderRecord, code, with_for_update=True, populate_existing=True)
    if adapter:
        record(db, adapter)
    if row.support_key != key:
        return {"status": row.support_status, "order": code}
    now = billing.utc_now()
    billing.expire_order(db, order, now)
    if report and task and snapshot.state == order.state:
        compare(db, order, report, now)
        db.flush()
    sub = db.scalar(select(m.AiSubscription).where(m.AiSubscription.order_code == code))
    if (not order.review and order.state in SETTLED and sub and sub.user_id == uid
            and remote in ("paid", "unavailable")):
        state = "scheduled" if utc(sub.starts_at) > now else "active"
        end = utc(sub.grace_until or sub.ends_at)
        if sub.state in ("expired", "revoked") or (end and end <= now):
            state = "ended"
    else:
        state = "review"
        task = db.get(Check, code)
        if not task:
            task = Check(order_code=code, next_check=now)
            db.add(task)
            db.flush()
        if not order.review:
            mark(db, order, "payment_support")
        if not report:
            task.outcome, task.checked_at = remote, now
        for admin in db.scalars(select(m.User).where(func.lower(m.User.email) == AI_ADMIN_EMAIL.lower())):
            if is_ai_admin(admin):
                labels = billing.TEXT.get(admin.ui_language, billing.TEXT["vi"])
                alert = dialect_insert(db, m.Notification).values(
                    user_id=admin.id, type="ai_payment_alert", title=labels["check_order"], body=labels["review_purchase"],
                    data={"event": "support_requested"}, url="/admin/ai/payments", created_at=now,
                    dedupe_key=f"support:{code}:{admin.id}")
                db.execute(alert.on_conflict_do_nothing(index_elements=["dedupe_key"]))
    row.support_status = state
    billing.event(db, order, "support_" + state, now)
    db.commit()
    return {"status": state, "order": code, "gateway": remote}
