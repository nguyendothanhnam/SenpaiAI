from datetime import datetime, timedelta, timezone
from typing import Optional
from jose import JWTError, jwt
from passlib.context import CryptContext
from fastapi import HTTPException, status, Depends
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
from ..core.config import settings
from ..core.database import get_db
from ..models.database import User
from ..models.schemas import TokenData
from ..services.ai_gateway import identify_user

# Password hashing
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")

# JWT token handling
security = HTTPBearer()
AI_ADMIN_EMAIL = "admin@senpai.com"
ADMIN_SESSION_PREFIX = "admin:"


def is_ai_admin_email(email: str) -> bool:
    return email.strip().casefold() == AI_ADMIN_EMAIL


def is_ai_admin(user: User) -> bool:
    return user.is_active and user.role == "admin" and is_ai_admin_email(user.email)

def verify_password(plain_password: str, hashed_password: str) -> bool:
    """Verify a password against its hash."""
    return pwd_context.verify(plain_password, hashed_password)

def get_password_hash(password: str) -> str:
    """Hash a password."""
    return pwd_context.hash(password)

def create_access_token(data: dict, expires_delta: Optional[timedelta] = None):
    """Create a JWT access token."""
    to_encode = data.copy()
    if expires_delta:
        expire = datetime.utcnow() + expires_delta
    else:
        expire = datetime.utcnow() + timedelta(minutes=settings.access_token_expire_minutes)
    
    to_encode.update({"exp": expire})
    encoded_jwt = jwt.encode(to_encode, settings.secret_key, algorithm=settings.algorithm)
    return encoded_jwt

def access_claims(token: str, credentials_exception):
    """Verify a JWT token and return the email."""
    try:
        payload = jwt.decode(token, settings.secret_key, algorithms=[settings.algorithm])
        email: str = payload.get("sub")
        if email is None:
            raise credentials_exception
        return payload
    except JWTError:
        raise credentials_exception from None


def verify_token(token: str, credentials_exception):
    payload = access_claims(token, credentials_exception)
    if str(payload.get("sid", "")).startswith(ADMIN_SESSION_PREFIX):
        raise credentials_exception
    if is_ai_admin_email(payload["sub"]):
        raise HTTPException(403, "admin_learning_disabled")
    return TokenData(email=payload["sub"])

def authenticated_session(credentials, db):
    credentials_exception = HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Could not validate credentials",
        headers={"WWW-Authenticate": "Bearer"},
    )
    
    payload = access_claims(credentials.credentials, credentials_exception)
    user = db.query(User).filter(User.email == payload["sub"]).first()
    if user is None:
        raise credentials_exception
    sid = payload.get("sid")
    if not user.is_active or user.deleted_at or user.temporary_until or (not sid and user.sessions_revoked_at):
        raise credentials_exception
    if sid:
        from ..models.database import AuthSession
        session = db.query(AuthSession).filter_by(id=sid, user_id=user.id, revoked=False).first()
        if not session or (session.expires_at.astimezone(timezone.utc) if session.expires_at.tzinfo else session.expires_at.replace(tzinfo=timezone.utc)) <= datetime.now(timezone.utc):
            raise credentials_exception
    return user, sid


def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: Session = Depends(get_db),
):
    user, sid = authenticated_session(credentials, db)
    if str(sid).startswith(ADMIN_SESSION_PREFIX):
        raise HTTPException(401, "session_expired")
    if is_ai_admin_email(user.email):
        raise HTTPException(403, "admin_learning_disabled")
    identify_user(user)
    return user

def get_current_active_user(current_user: User = Depends(get_current_user)):
    """Get the current active user."""
    if not current_user.is_active:
        raise HTTPException(status_code=400, detail="Inactive user")
    return current_user


def require_admin_session(
    credentials: HTTPAuthorizationCredentials = Depends(security),
    db: Session = Depends(get_db),
):
    user, sid = authenticated_session(credentials, db)
    if not is_ai_admin(user) or not str(sid).startswith(ADMIN_SESSION_PREFIX):
        raise HTTPException(status_code=403, detail="forbidden")
    return user, sid


def require_admin(session=Depends(require_admin_session)):
    user, _ = session
    return user

