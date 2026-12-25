"""Short-lived web sessions for the dedicated SenpaiAI administrator."""

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from ..core.auth import is_ai_admin_email, require_admin_session, verify_password
from ..core.database import get_db
from ..models.database import AuthSession, User
from ..models.schemas import UserLogin
from ..services.auth_sessions import start_admin_session
from ..services.accounts import verified
from ..services.auth_throttle import apply as throttle_auth
from .admin_ai import prevent_cache

router = APIRouter(prefix="/api/admin/ai/auth", include_in_schema=False,
                   dependencies=[Depends(prevent_cache)])


@router.post("/login")
async def login(body: UserLogin, request: Request, db: Session = Depends(get_db)):
    await run_in_threadpool(throttle_auth, db, request, "admin_login", body.email)
    if is_ai_admin_email(body.email):
        users = db.scalars(select(User).where(func.lower(User.email) == body.email.casefold()).limit(2)).all()
        if len(users) == 1 and users[0].role == "admin":
            user = users[0]
            if await run_in_threadpool(verify_password, body.password, user.hashed_password):
                return start_admin_session(db, verified(db, user, admin=True))
    raise HTTPException(401, "admin_login_invalid")


@router.get("/me")
def me(session=Depends(require_admin_session)):
    user, _ = session
    return {"id": user.id}


@router.post("/logout", status_code=204)
def logout(db: Session = Depends(get_db), session=Depends(require_admin_session)):
    user, sid = session
    db.execute(update(AuthSession).where(AuthSession.id == sid, AuthSession.user_id == user.id).values(revoked=True))
    db.commit()
    return Response(status_code=204, headers={"Cache-Control": "no-store"})
