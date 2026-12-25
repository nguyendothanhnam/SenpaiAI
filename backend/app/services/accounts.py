"""Account state shared by login and the administrative transaction."""
import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException
from sqlalchemy import select, update

from ..core.auth import get_password_hash, is_ai_admin_email
from ..core.config import settings
from ..models.database import AuthSession, User
from .admin_access import audit, guard_last_admin, lock_access_changes


def now():
    return datetime.now(timezone.utc)


def utc(value):
    return value.replace(tzinfo=timezone.utc) if value and not value.tzinfo else value


def status(user):
    if user.deleted_at:
        return "deleted"
    if user.is_active or user.locked_at and user.locked_until and utc(user.locked_until) <= now():
        return "active"
    return "locked"


def summary(user):
    state = status(user)
    return {"status": state, "is_active": state == "active", "last_login_at": utc(user.last_login_at),
            "locked_at": utc(user.locked_at), "locked_until": utc(user.locked_until),
            "locked_by": user.locked_by, "lock_reason": user.lock_reason, "lock_public": bool(user.lock_public),
            "deleted_at": utc(user.deleted_at), "must_change": bool(user.temporary_until)}


def snapshot(user):
    """Only record access state. No email, password material or session identifiers."""
    return {"status": status(user), "role": user.role,
            "until": utc(user.locked_until).isoformat() if user.locked_until else None,
            "must_change": bool(user.temporary_until), "public": bool(user.lock_public)}


def record(db, actor, target, action, reason, *, previous=None, **fields):
    audit(db, actor_id=actor, target_id=target, source="api", action="account_" + action,
          before=previous, after={"reason": reason, **fields})


def revoke(db, user):
    user.sessions_revoked_at = now()
    db.execute(update(AuthSession).where(AuthSession.user_id == user.id, AuthSession.revoked.is_(False))
               .values(revoked=True).execution_options(synchronize_session=False))


def set_lock(user, actor=None, reason=None, until=None, public=False):
    user.is_active = actor is None
    user.locked_at = now() if actor else None
    user.locked_by, user.lock_reason = actor, reason
    user.locked_until, user.lock_public = until, public


def verified(db, user, *, admin=False, changing=False):
    # Password checking happens outside the write lock. Reject stale checks after reset or revocation.
    from ..core.auth import is_ai_admin
    expected = (user.hashed_password, user.sessions_revoked_at)
    lock_access_changes(db)
    user = db.scalar(select(User).where(User.id == user.id).with_for_update().execution_options(populate_existing=True))
    if not user or (user.hashed_password, user.sessions_revoked_at) != expected or user.deleted_at:
        raise HTTPException(401, "session_expired")
    if status(user) == "locked":
        raise HTTPException(403, {"code": "account_locked", "until": utc(user.locked_until).isoformat() if user.locked_until else None,
                                  "reason": user.lock_reason if user.lock_public else None})
    if not user.is_active:
        set_lock(user)
        record(db, None, user.id, "auto_unlock", "lock_expired")
    if admin and not is_ai_admin(user):
        raise HTTPException(403, "forbidden")
    if user.temporary_until:
        if utc(user.temporary_until) <= now():
            raise HTTPException(403, "temporary_expired")
        if not changing:
            raise HTTPException(403, "password_change_required")
    elif changing:
        raise HTTPException(409, "change_not_required")
    return user


def temporary(user):
    secret = secrets.token_urlsafe(18)
    user.hashed_password = get_password_hash(secret)
    user.temporary_until = now() + timedelta(hours=24)
    return {"id": user.id, "temporary_password": secret, "expires_at": user.temporary_until}


def email_digest(user_id, email):
    return hmac.new(settings.secret_key.encode(), f"erase/{user_id}/{email.strip().casefold()}".encode(),
                    hashlib.sha256).hexdigest()


def check_email(user, value):
    expected = user.deleted_email_digest if user.deleted_at else email_digest(user.id, user.email)
    if not expected or not hmac.compare_digest(expected, email_digest(user.id, value)):
        raise HTTPException(409, "email_confirmation_failed")


def erase_identity(user):
    user.deleted_email_digest = email_digest(user.id, user.email)
    user.current_jlpt_level = "N5"
    user.email = secrets.token_hex(16) + "@deleted.invalid"
    user.username = "deleted_" + secrets.token_hex(12)
    user.hashed_password = get_password_hash(secrets.token_urlsafe(36))
    user.deleted_at, user.temporary_until, user.last_login_at = now(), None, None
    set_lock(user)
    user.is_active, user.role, user.ai_locked = False, "user", True
    user.avatar_type = user.avatar_code = user.avatar_color = user.avatar_upload_key = None
    user.avatar_updated_at = user.avatar_upload_window_at = user.avatar_upload_attempts = None
    user.exercise_points, user.learning_goals, user.placement_override, user.ui_language = 0, [], None, None


def protect(db, user, actor):
    if actor == user.id or is_ai_admin_email(user.email):
        raise HTTPException(409, "protected_account")
    guard_last_admin(db, user, remains_available=False)
