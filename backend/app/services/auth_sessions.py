"""Opaque, hashed, single-use refresh credentials with an absolute lifetime."""
import hashlib
import secrets
from datetime import datetime, timedelta, timezone
from fastapi import HTTPException
from sqlalchemy import update
from ..core.config import settings
from ..core.auth import ADMIN_SESSION_PREFIX, create_access_token, is_ai_admin_email
from ..models.database import AuthSession, User


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def token_response(user, row, secret):
    return {
        'access_token': create_access_token({'sub': user.email, 'sid': row.id, 'jti': secrets.token_hex(16)}),
        'token_type': 'bearer',
        'expires_in': settings.access_token_expire_minutes * 60,
        'refresh_token': f'{row.id}.{secret}',
        'refresh_expires_at': row.expires_at,
    }


def start_session(db, user):
    if not user.is_active or user.deleted_at or user.temporary_until:
        raise HTTPException(401, "session_expired")
    user.last_login_at = datetime.now(timezone.utc)
    if is_ai_admin_email(user.email):
        raise HTTPException(403, "admin_learning_disabled")
    secret = secrets.token_urlsafe(48)
    row = AuthSession(id=secrets.token_hex(24), user_id=user.id, refresh_hash=digest(secret),
                      expires_at=datetime.now(timezone.utc) + timedelta(days=settings.refresh_token_expire_days), revoked=False)
    db.add(row)
    db.commit()
    return token_response(user, row, secret)


def start_admin_session(db, user):
    if not user.is_active or user.deleted_at or user.temporary_until:
        raise HTTPException(401, "session_expired")
    user.last_login_at = datetime.now(timezone.utc)
    expires_in = timedelta(minutes=settings.access_token_expire_minutes)
    row = AuthSession(id=ADMIN_SESSION_PREFIX + secrets.token_hex(24), user_id=user.id,
                      refresh_hash=digest(secrets.token_urlsafe(48)),
                      expires_at=datetime.now(timezone.utc) + expires_in, revoked=False)
    db.add(row)
    db.commit()
    return {"access_token": create_access_token({"sub": user.email, "sid": row.id}, expires_in),
            "expires_in": int(expires_in.total_seconds())}


def rotate_session(db, token):
    sid, _, secret = token.partition('.')
    if sid.startswith(ADMIN_SESSION_PREFIX):
        raise HTTPException(401, 'session_expired')
    row = db.query(AuthSession).filter_by(id=sid).first()
    now = datetime.now(timezone.utc)
    if not row or row.revoked or (row.expires_at.astimezone(timezone.utc) if row.expires_at.tzinfo else row.expires_at.replace(tzinfo=timezone.utc)) <= now:
        raise HTTPException(401, 'session_expired')
    user = db.query(User).filter_by(id=row.user_id, is_active=True, deleted_at=None, temporary_until=None).first()
    if not user:
        raise HTTPException(401, 'session_expired')
    if is_ai_admin_email(user.email):
        raise HTTPException(403, "admin_learning_disabled")
    next_secret = secrets.token_urlsafe(48)
    # Compare-and-swap also protects SQLite and simultaneous refresh requests.
    changed = db.execute(update(AuthSession).where(AuthSession.id == sid,
        AuthSession.refresh_hash == digest(secret), AuthSession.revoked.is_(False))
        .values(refresh_hash=digest(next_secret)), execution_options={'synchronize_session': False}).rowcount
    if changed != 1:
        db.rollback()
        raise HTTPException(401, 'refresh_token_reused')
    db.commit()
    return token_response(user, row, next_secret)


def revoke_session(db, token):
    sid, _, secret = token.partition('.')
    db.query(AuthSession).filter_by(id=sid, refresh_hash=digest(secret)).update({'revoked': True})
    db.commit()
