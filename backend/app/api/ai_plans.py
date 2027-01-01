"""Compatibility response for clients built with the earlier settings panel."""

from fastapi import APIRouter, Depends, Response
from sqlalchemy.orm import Session

from ..core.auth import get_current_active_user
from ..core.database import get_db
from ..models.database import User
from ..services.ai_plans import summary
from ..services.ai_packages import usage_view

router = APIRouter(prefix="/ai-plans", tags=["ai-plans"])


@router.get("/me")
def own_plan(user: User = Depends(get_current_active_user), db: Session = Depends(get_db)):
    return {**summary(db, user.id), "can_manage": False}


@router.get("/effective")
def effective_plan(response: Response, user: User = Depends(get_current_active_user), db: Session = Depends(get_db)):
    response.headers["Cache-Control"] = "no-store"
    return usage_view(db, user)
