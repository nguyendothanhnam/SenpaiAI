"""Server-side rollout controls. Writers serialize with order creation."""
import hashlib
import json
from datetime import timedelta
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import func, select

from ..core.auth import is_ai_admin, is_ai_admin_email
from ..core.config import settings
from ..models import database as m
from .admin_access import lock_access_changes
from .ai_packages import _record
from .payment_gateways import mode, provider_id


def current(db):
    return db.get(m.PaymentControl, provider_id(), populate_existing=True)


def member(user, uid):
    available = bool(user and user.is_active and not user.deleted_at and user.role != "admin" and not is_ai_admin_email(user.email))
    username = user.username if user and not user.deleted_at else None
    if username and "@" in username:
        username = username[:1] + "***@" + username.split("@", 1)[1][:1] + "***"
    return {"id": uid, "username": username,
            "active": available}


def lookup(db, value):
    # Exact username or email. Send the query in a POST body to keep it out of access logs.
    user = m.User
    rows = db.scalars(select(user).where(user.deleted_at.is_(None),
        (func.lower(user.email) == value.lower()) | (func.lower(user.username) == value.lower())).limit(2)).all()
    if len(rows) != 1:
        raise HTTPException(422, "invalid_payment_users")
    return member(rows[0], rows[0].id)


def policy(db):
    row = current(db)
    ids = row.allowed if row else []
    users = {u.id: u for u in db.scalars(select(m.User).where(m.User.id.in_(ids)))} if ids else {}
    return {
        "members": [member(users.get(uid), uid) for uid in ids],
        "provider": provider_id(), "paused": bool(row and row.paused),
        "allowed": row.allowed if row else [], "version": row.version if row else 0,
        "trial": mode() == "live",
        "order_limit": settings.payment_limit_vnd,
        "user_daily_limit": settings.payment_daily_limit_vnd,
        "global_daily_limit": settings.payment_global_daily_limit_vnd,
    }


def change(db, actor_id, body):
    lock_access_changes(db)
    if not is_ai_admin(db.get(m.User, actor_id, populate_existing=True)):
        raise HTTPException(403, "forbidden")
    if body.provider != provider_id():
        raise HTTPException(409, "payment_control_conflict")
    allowed = sorted(set(body.allowed))
    fingerprint = hashlib.sha256(json.dumps([body.provider, body.version, body.paused, allowed,
                                             body.reason], ensure_ascii=False).encode()).hexdigest()
    previous = db.get(m.PaymentControlRequest, (actor_id, str(body.request_id)))
    if previous:
        if previous.fingerprint != fingerprint:
            raise HTTPException(409, "payment_control_conflict")
        return {"version": previous.version}
    before = policy(db)
    if before["version"] != body.version:
        raise HTTPException(409, "payment_control_conflict")
    added = sorted(set(allowed) - set(before["allowed"]))
    if added:
        users = db.scalars(select(m.User).where(m.User.id.in_(added), m.User.is_active.is_(True),
                                                   m.User.deleted_at.is_(None))).all()
        if len(users) != len(added) or any(not member(u, u.id)["active"] for u in users):
            raise HTTPException(422, "invalid_payment_users")
    row = current(db)
    if not row:
        row = m.PaymentControl(scope=provider_id())
        db.add(row)
    row.allowed, row.paused, row.version = allowed, body.paused, body.version + 1
    db.add(m.PaymentControlRequest(actor_id=actor_id, request_id=str(body.request_id),
                                   version=row.version, fingerprint=fingerprint))

    def summary(paused, members, version):
        return {"provider": body.provider, "disabled": paused, "count": len(members), "version": version}

    removed = sorted(set(before["allowed"]) - set(allowed))
    prior = summary(before["paused"], before["allowed"], before["version"])
    after = summary(body.paused, allowed, row.version)
    prior["tester_ids"] = removed
    after["tester_ids"] = added
    _record(db, actor_id, "ai_payment_controls_changed", prior, after, reason=body.reason)
    return {"version": row.version}


def guard(db, uid):
    row = current(db)
    if row and row.paused:
        raise HTTPException(409, "payment_unavailable")
    if mode() == "live" and (not row or uid not in row.allowed
                             or not member(db.get(m.User, uid, populate_existing=True), uid)["active"]):
        raise HTTPException(403, "plan_not_for_sale")


def eligible(db, uid):
    try:
        guard(db, uid)
    except HTTPException:
        return False
    return True


def reserve_day(db, amount, now):
    local = now.astimezone(ZoneInfo(settings.app_timezone))
    start = local.replace(hour=0, minute=0, second=0, microsecond=0)
    order = m.AiOrder
    total = db.scalar(select(func.sum(order.amount)).where(
        order.created_at >= start, order.created_at < start + timedelta(days=1),
        order.sandbox.is_(mode() != "live"))) or 0
    if total + amount > settings.payment_global_daily_limit_vnd:
        raise HTTPException(409, "payment_limit_exceeded")
