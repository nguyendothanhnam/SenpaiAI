"""Operator-controlled account access and append-only administrative audit."""

from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import func, select, update
from ..core.auth import is_ai_admin_email

from ..models.database import AdminAccessGuard, AdminAction, User
from .ai_usage import dialect_insert


def lock_access_changes(db):
    insert = dialect_insert(db, AdminAccessGuard).values(id=1, revision=0)
    db.execute(insert.on_conflict_do_nothing(index_elements=["id"]))
    db.execute(update(AdminAccessGuard).where(AdminAccessGuard.id == 1).values(revision=AdminAccessGuard.revision))


def access_state(user):
    return {"role": user.role, "ai_locked": user.ai_locked, "active": bool(user.is_active)}


def guard_last_admin(db, user, *, remains_available):
    if remains_available or user.role != "admin" or not user.is_active:
        return
    if is_ai_admin_email(user.email):
        raise HTTPException(409, "last_admin_required")
    other = db.scalar(select(User.id).where(User.id != user.id, User.role == "admin",
                                           User.is_active.is_(True), User.ai_locked.is_(False)).limit(1))
    if other is None:
        raise HTTPException(409, "last_admin_required")


def audit(db, *, actor_id=None, actor_label=None, target_id, source, action, before, after):
    from .admin_audit import clean, safe_text

    db.add(AdminAction(actor_ref=actor_id, actor_label=safe_text(actor_label), target_ref=target_id,
                       source=source, action=action, before=clean(before, writing=True), after=clean(after, writing=True),
                       created_at=datetime.now(timezone.utc)))


def change_access(db, email, *, source="cli", actor_id=None, actor_label=None, role=None, ai_locked=None):
    if role is not None and role not in {"user", "admin"}:
        raise ValueError("invalid_role")
    lock_access_changes(db)
    users = db.scalars(select(User).where(func.lower(User.email) == email.strip().lower())
                       .with_for_update().limit(2)).all()
    if len(users) != 1:
        raise HTTPException(404, "unique_account_required")
    user = users[0]
    if role == "admin" and not is_ai_admin_email(user.email):
        raise HTTPException(403, "admin_account_restricted")
    if role == "admin" and not user.is_active:
        raise HTTPException(409, "inactive_admin_account")
    before = access_state(user)
    after = {**before, "role": role if role is not None else user.role,
             "ai_locked": ai_locked if ai_locked is not None else user.ai_locked}
    guard_last_admin(db, user, remains_available=after["role"] == "admin" and after["active"] and not after["ai_locked"])
    if before != after:
        user.role, user.ai_locked = after["role"], after["ai_locked"]
        audit(db, actor_id=actor_id, actor_label=actor_label, target_id=user.id, source=source,
              action="account_access_changed", before=before, after=after)
    return user.id


def set_user_ai_lock(db, user, *, actor_id, locked, reason):
    """Change an AI lock under the existing access-change transaction lock."""
    before = access_state(user)
    if user.ai_locked == locked:
        return
    guard_last_admin(db, user, remains_available=not locked)
    user.ai_locked = locked
    audit(db, actor_id=actor_id, target_id=user.id, source="api", action="account_ai_lock_changed",
          before=before, after={**access_state(user), "reason": reason})
