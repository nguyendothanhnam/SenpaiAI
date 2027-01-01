"""Shared write/read boundary for the append-only administrative history."""
import re
import uuid
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import func, or_, select

from ..core.config import settings
from ..models.database import AdminAction as Event, AiPackage, User
from ..models.ai_package import Configuration, FEATURES
from .ai_packages import OFFER_FIELDS, stamp

# A positive schema also applies to historical rows and nested snapshots.
FIELDS = set("""
status role until must_change public active ai_locked state operation_id account_id count provider version package reason
mode preserved_accounts disabled disabled_features code name description enabled package_code number configuration notes
created_at effective_at activated_at withdrawn_at offer provider model simple complex
id source pinned_version starts_at ends_at
kind value expires_at order version revoked_at refunded refund amount status item_id item_type name_key
translations vi en template owners operation product_type price for_sale display_order sale_price sale_start sale_end effective_price cutoff days removed
""".split())
FIELDS.update(OFFER_FIELDS)
FIELDS.add("tester_ids")
FIELDS.update(Configuration.model_fields)
FIELDS.update(FEATURES)
EMAIL = re.compile(r"[\w.+%-]+@[\w.-]+")
SECRET = re.compile(
    r"(?i)(?:password|passwd|passphrase|pwd|secret|bearer|authorization|cookie|session|token(?!s\b)|"
    r"api[\s_-]*key|private[\s_-]*key|m\u1eadt kh\u1ea9u|m\u00e3 phi\u00ean|kh\u00f3a api|-----BEGIN|sk-[\w-]+|gh[pousr]_|"
    r"AKIA[A-Z0-9]{16}|eyJ[\w-]+\.[\w-]+\.|[a-z0-9_-]{40,})"
)


def safe_text(value):
    if not isinstance(value, str):
        return value
    if SECRET.search(value) or re.search(r"(?i)(?:key|auth|sid|jwt|pin)\s*[:=]", value):
        return "[redacted]"
    return EMAIL.sub(lambda m: m[0][0] + "***@" + m[0].split("@")[1][:1] + "***", value)


def operation_code(request_key):
    # Never copy arbitrary client-supplied key material into an audit snapshot.
    return str(uuid.uuid5(uuid.NAMESPACE_URL, "admin-account:" + request_key))


def clean(value, *, writing=False):
    if isinstance(value, dict):
        result = {}
        for key, item in value.items():
            if key not in FIELDS:
                continue
            if key == "operation_id" and isinstance(item, str) and writing:
                result[key] = operation_code(item)
            else:
                result[key] = clean(item, writing=writing)
        return result
    if isinstance(value, list):
        return [clean(item, writing=writing) for item in value]
    return safe_text(value)


def mask_number(number):
    return f"***{str(number)[-2:]}" if number is not None else ""


def csv_cell(value):
    value = re.sub(r"\s+", " ", str(value)).strip()
    return "'" + value if value.startswith(("=", "+", "-", "@")) else value


def category(action):
    if action.startswith("account_") or action == "admin_account_deleted":
        return "user"
    if action.startswith(("ai_refund_", "ai_subscription_", "ai_order_")):
        return "order"
    if action.startswith("ai_override_") or action == "ai_package_assigned":
        return "user"
    if action == "gold_shop_changed":
        return "shop"
    if action in ("ai_payment_controls_changed", "ai_quota_mode_changed", "ai_emergency_changed", "ai_default_changed"):
        return "settings"
    if action.startswith("ai_"):
        return "package"
    return "system"


def history_query(db, *, actor_id=None, target_id=None, action=None, actor="", kind="", reason="",
                  start: date | None = None, end: date | None = None):
    actions = db.scalars(select(Event.action).distinct().order_by(Event.action)).all()
    query = select(Event)
    if target_id is not None:
        query = query.where(Event.target_id == target_id)
    if actor_id is not None:
        query = query.where(Event.actor_id == actor_id)
    if actor.strip():
        name = actor.strip().lower()
        query = query.where(Event.actor_id.in_(select(User.id).where(
            User.deleted_at.is_(None), or_(func.lower(User.username).contains(name, autoescape=True),
                                           func.lower(User.email).contains(name, autoescape=True)))))
    if action:
        query = query.where(Event.action == action)
    if kind:
        query = query.where(Event.action.in_([key for key in actions if category(key) == kind]))
    if reason.strip():
        query = query.where(func.lower(Event.after["reason"].as_string()).contains(reason.strip().lower(), autoescape=True))
    if (start and end and start > end) or end == date.max:
        raise HTTPException(422, "invalid_date_range")
    zone = ZoneInfo(settings.app_timezone)
    if start == date.min:
        raise HTTPException(422, "invalid_date_range")
    if start:
        query = query.where(Event.created_at >= datetime.combine(start, time.min, zone).astimezone(timezone.utc))
    if end:
        query = query.where(Event.created_at < datetime.combine(end + timedelta(days=1), time.min, zone).astimezone(timezone.utc))
    return query.order_by(Event.created_at.desc(), Event.id.desc()), actions


def present(db, rows):
    ids = {uid for row in rows for uid in (row.actor_id, row.target_id) if uid is not None}
    users = {user.id: user for user in db.execute(select(User.id, User.username, User.email)
             .where(User.id.in_(ids), User.deleted_at.is_(None)))} if ids else {}

    def identity(uid):
        if uid is None:
            return None
        user = users.get(uid)
        if not user:
            return {"id": uid, "deleted": True}
        return {"id": uid, "username": safe_text(user.username), "email": safe_text(user.email)}

    codes = {code
             for row in rows for data in (row.before, row.after)
             if isinstance(data, dict)
             for code in [data.get("package_code") or data.get("package") or
                          (data.get("code") if category(row.action) == "package" else None)]
             if isinstance(code, str)}
    names = {code: safe_text(name) for code, name in db.execute(
        select(AiPackage.code, AiPackage.name).where(AiPackage.code.in_(codes)))} if codes else {}
    for row in rows:
        before, after = clean(row.before), clean(row.after)
        data = {**(before or {}), **(after or {})}
        kind = category(row.action)
        code = data.get("package_code") or data.get("package") or data.get("code")
        yield dict(id=row.id, actor_id=row.actor_id, target_id=row.target_id, source=row.source,
                   action=row.action, before=before, after=after, created_at=stamp(row.created_at),
                   actor=identity(row.actor_ref), target=identity(row.target_ref or data.get("account_id")),
                   kind=kind, package_name=data.get("name") or names.get(code),
                   package_code=code if kind != "order" else data.get("package_code"))
