from datetime import datetime, timezone
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, Path
from sqlalchemy import update
from sqlalchemy.orm import Session

from ..core.auth import get_current_active_user
from ..core.database import get_db
from ..data import badge_catalog as catalog
from ..models.database import User, UserBadge
from ..services import badges

router = APIRouter(prefix="/badges", tags=["learning badges"])
Owner = Depends(get_current_active_user)
Database = Depends(get_db)
Code = Annotated[str, Path(min_length=1, max_length=32, pattern=r"^[a-z_]+$")]
Tier = Literal["bronze", "silver", "gold"]


def collection(db, user_id, *, apply):
    counts, _ = badges.evaluate(db, user_id, apply=apply)
    owned = badges.awards(db, user_id)
    items = []
    for badge in catalog.CATALOG:
        row = owned.get((badge.code, badge.tier))
        if row is not None or not badge.hidden:
            items.append(badges.serialize(badge, row, counts[badge.code]))
    return {"items": items, "pin_limit": catalog.PIN_LIMIT, "lifetime_coin_cap": catalog.LIFETIME_COIN_CAP}


@router.get("")
def list_badges(user: User = Owner, db: Session = Database):
    return collection(db, user.id, apply=False)


@router.post("/evaluate")
def evaluate_badges(user: User = Owner, db: Session = Database):
    return collection(db, user.id, apply=True)


@router.get("/unseen")
def unseen_badges(user: User = Owner, db: Session = Database):
    owned = badges.awards(db, user.id)
    items = [
        badges.serialize(catalog.BY_KEY[key], row)
        for key, row in owned.items() if row.seen_at is None and key in catalog.BY_KEY
    ]
    return sorted(items, key=lambda item: item["earned_at"], reverse=True)


@router.post("/seen")
def mark_seen(user: User = Owner, db: Session = Database):
    result = db.execute(update(UserBadge).where(UserBadge.user_id == user.id, UserBadge.seen_at.is_(None))
                        .values(seen_at=datetime.now(timezone.utc)))
    db.commit()
    return {"updated": result.rowcount}


@router.put("/{code}/{tier}/pin")
def pin_badge(code: Code, tier: Tier, user: User = Owner, db: Session = Database):
    return badges.set_pin(db, user.id, code, tier, True)


@router.delete("/{code}/{tier}/pin")
def unpin_badge(code: Code, tier: Tier, user: User = Owner, db: Session = Database):
    return badges.set_pin(db, user.id, code, tier, False)
