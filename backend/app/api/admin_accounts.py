"""Restricted account operations in the existing admin console."""
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Path, Response
from pydantic import AwareDatetime, EmailStr, Field, StrictBool, model_validator
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError

from .admin_ai_packages import PackageRoute, editor, limit_admin_reads
from .auth import erase_account
from ..core.auth import is_ai_admin_email
from ..models import database as m
from ..models.ai_package import Assignment, Code, Confirmed, Reason
from ..services import accounts as a
from ..services.personal_export import build_archive

router = APIRouter(prefix="/api/admin/ai/users", include_in_schema=False, route_class=PackageRoute,
                   dependencies=[Depends(limit_admin_reads)])
Id = Annotated[int, Field(strict=True, gt=0, le=2147483647)]
Target = Annotated[int, Path(ge=1, le=2147483647)]


class Operation(Confirmed):
    reason: Reason
    request_key: Annotated[str, Field(pattern=r"^[a-zA-Z0-9_-]{8,64}$")]


class Create(Operation):
    email: EmailStr
    username: Annotated[str, Field(pattern=r"^[a-zA-Z0-9_]{3,20}$")]
    role: Literal["admin", "user"]
    package_code: Code


class Lock(Operation):
    ids: Annotated[list[Id], Field(min_length=1, max_length=25)]
    until: AwareDatetime | None = None
    public: StrictBool = False


class Erase(Operation):
    email: EmailStr | None = None  # Older admin clients confirm with the original email.
    account_tag: str | None = Field(default=None, min_length=2, max_length=280, strict=True)

    @model_validator(mode="after")
    def one_confirmation(self):
        if (self.account_tag is None) == (self.email is None):
            raise ValueError("one_account_confirmation_required")
        return self


def once(admin, body):
    from ..services.admin_audit import operation_code

    keys = (operation_code(body.request_key), body.request_key)
    # editor serializes access changes, including competing requests with the same key.
    if any(admin.db.get(m.AdminOperationReceipt, (admin.actor, key)) for key in keys):
        raise HTTPException(409, "operation_already_processed")
    if admin.db.scalar(select(m.AdminAction.id).where(
            m.AdminAction.actor_ref == admin.actor, m.AdminAction.source == "api",
            m.AdminAction.after["operation_id"].as_string().in_(keys)).limit(1)):
        raise HTTPException(409, "operation_already_processed")


def target(admin, uid, *, deleted=False):
    user = admin.db.scalar(select(m.User).where(m.User.id == uid).with_for_update()
                           .execution_options(populate_existing=True))
    if not user or (user.deleted_at and not deleted):
        raise HTTPException(404, "account_not_found")
    a.protect(admin.db, user, admin.actor)
    return user


def save(admin, user, body, action, **fields):
    a.record(admin.db, admin.actor, user.id, action, body.reason, operation_id=body.request_key, state=a.snapshot(user), **fields)


@router.post("", status_code=201)
def create(body: Create, admin=Depends(editor)):
    once(admin, body)
    if is_ai_admin_email(body.email) != (body.role == "admin"):
        raise HTTPException(403, "admin_account_restricted")
    db = admin.db
    if db.scalar(select(m.User.id).where(or_(func.lower(m.User.email) == body.email.lower(),
                                             func.lower(m.User.username) == body.username.lower()))):
        raise HTTPException(409, "account_duplicate")
    user = m.User(email=body.email, username=body.username, role=body.role, sessions_revoked_at=a.now())
    result = a.temporary(user)
    try:
        db.add(user)
        db.flush()
        admin.assign(Assignment(user_ids=[user.id], package_code=body.package_code, confirm=True, reason=body.reason))
        save(admin, user, body, "created", role=body.role, package=body.package_code)
        result["id"] = user.id
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "account_duplicate") from None
    return result


@router.post("/lock")
def lock(body: Lock, admin=Depends(editor)):
    once(admin, body)
    if len(set(body.ids)) != len(body.ids) or body.until and body.until <= a.now():
        raise HTTPException(422, "invalid_lock")
    users = [target(admin, uid) for uid in sorted(body.ids)]
    if any(a.status(user) != "active" for user in users):
        raise HTTPException(409, "account_state_changed")
    for user in users:
        previous = a.snapshot(user)
        a.set_lock(user, admin.actor, body.reason, body.until, body.public)
        a.revoke(admin.db, user)
        save(admin, user, body, "locked", previous=previous, until=body.until.isoformat() if body.until else None,
             public=body.public, count=len(users))
    admin.db.commit()
    return {"count": len(users)}


@router.post("/{uid}/unlock")
def unlock(uid: Target, body: Operation, admin=Depends(editor)):
    once(admin, body)
    user = target(admin, uid)
    if a.status(user) != "locked":
        raise HTTPException(409, "account_state_changed")
    previous = a.snapshot(user)
    a.set_lock(user)
    a.revoke(admin.db, user)
    save(admin, user, body, "unlocked", previous=previous)
    admin.db.commit()
    return {"id": uid}


@router.post("/{uid}/logout-all")
def logout_all(uid: Target, body: Operation, admin=Depends(editor)):
    once(admin, body)
    user = target(admin, uid)
    a.revoke(admin.db, user)
    save(admin, user, body, "sessions_revoked")
    admin.db.commit()
    return {"id": uid}


@router.post("/{uid}/reset-password")
def reset_password(uid: Target, body: Operation, admin=Depends(editor)):
    once(admin, body)
    user = target(admin, uid)
    previous = a.snapshot(user)
    a.revoke(admin.db, user)
    result = a.temporary(user)
    save(admin, user, body, "password_reset", previous=previous)
    admin.db.commit()
    return result


@router.post("/{uid}/export")
def export(uid: Target, body: Operation, admin=Depends(editor)):
    once(admin, body)
    user = target(admin, uid)
    response = build_archive(admin.db, user, "zip")
    save(admin, user, body, "exported")
    admin.db.commit()
    return response


@router.post("/{uid}/soft-delete", status_code=204)
def soft_delete(uid: Target, body: Operation, admin=Depends(editor)):
    once(admin, body)
    user = target(admin, uid)
    erase_account(admin.db, user, soft=True, actor=admin.actor, reason=body.reason, operation_id=body.request_key)
    return Response(status_code=204)


@router.post("/{uid}/purge", status_code=204)
def purge(uid: Target, body: Erase, admin=Depends(editor)):
    once(admin, body)
    user = target(admin, uid, deleted=True)
    if a.status(user) not in {"locked", "deleted"}:
        raise HTTPException(409, "lock_before_delete")
    if body.email is not None:
        a.check_email(user, body.email)
    else:
        # Soft deletion has already replaced the login name with a private random value.
        name = "" if user.deleted_at else user.username
        if body.account_tag != f"{name}#{user.id}":
            raise HTTPException(409, "account_tag_mismatch")
    erase_account(admin.db, user, actor=admin.actor, reason=body.reason, operation_id=body.request_key)
    return Response(status_code=204)
