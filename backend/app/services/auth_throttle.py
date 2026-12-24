"""Short-lived atomic limits for login and registration identity/address pairs."""

import hmac
from time import time

from fastapi import HTTPException
from sqlalchemy import case, delete, or_, select

from ..core.config import settings
from ..models.database import AuthAttemptWindow as Window
from .ai_usage import dialect_insert


def subject(action, kind, value):
    payload = f"{action}:{kind}:{value.strip().casefold()}".encode()
    return hmac.digest(settings.secret_key.encode(), payload, "sha256").hex()


def apply(db, request, action, account):
    minute = int(time()) // 60
    address = request.client.host if request.client else "unknown"
    limits = (("address", address, settings.auth_address_limit), ("account", account, settings.auth_account_limit))
    for kind, value, limit in limits:
        key = subject(action, kind, value)
        stmt = dialect_insert(db, Window).values(subject=key, minute=minute, attempts=1)
        count = db.scalar(stmt.on_conflict_do_update(index_elements=["subject"],
            set_={"minute": minute, "attempts": case((Window.minute == minute, Window.attempts + 1), else_=1)},
            where=or_(Window.minute < minute, (Window.minute == minute) & (Window.attempts < limit)))
            .returning(Window.attempts))
        if count is None:
            db.commit()
            raise HTTPException(429, "auth_attempt_rate_limited",
                                headers={"Retry-After": str(max(1, 60 - int(time()) % 60))})
    db.commit()


def account_windows(db, email, *, remove=False):
    keys = {subject(action, "account", email): action for action in ("register", "login", "admin_login")}
    filters = Window.subject.in_(keys)
    if remove:
        db.execute(delete(Window).where(filters))
        return []
    return [{"action": keys[row.subject], "minute": row.minute, "attempts": row.attempts}
            for row in db.scalars(select(Window).where(filters))]
