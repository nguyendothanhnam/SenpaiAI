"""Admin-only changes to existing SKUs. Never edit the wallet or an ownership row."""
from typing import Annotated
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import AwareDatetime, Field, StrictBool
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .admin_ai import limit_admin_reads
from .admin_ai_packages import PackageRoute, editor
from ..core.config import settings
from ..core.database import get_db
from ..models.ai_package import Confirmed, Reason
from ..models.database import GoldShopItem as Item, GoldShopChange as Change, UserUnlockedItem as Owned, User
from ..services import gold_shop as shop
from ..services.admin_access import audit

router = APIRouter(prefix="/api/admin/ai/shop", tags=["admin-shop"], include_in_schema=False,
                   route_class=PackageRoute, dependencies=[Depends(limit_admin_reads)])
Kind = Annotated[str, Path(pattern=r"^[a-z][a-z0-9_-]{0,31}$")]
Code = Annotated[str, Path(pattern=r"^[a-z0-9][a-z0-9_-]{0,63}$")]
Gold = Annotated[int, Field(strict=True, ge=0, le=2_147_483_647)]


class Edit(Confirmed):
    version: Annotated[int, Field(strict=True, ge=1, le=2_147_483_646)]
    request_key: Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{8,64}$")]
    reason: Reason
    price: Gold
    for_sale: StrictBool
    display_order: Gold
    sale_price: Gold | None = None
    sale_start: AwareDatetime | None = None
    sale_end: AwareDatetime | None = None


def bounds():
    return {"min_price": settings.gold_shop_min_price, "max_price": settings.gold_shop_max_price}


def require_catalog(db):
    if not shop.available(db):
        raise HTTPException(503, "shop_migration_required")


@router.get("")
def inventory(db: Session = Depends(get_db)):
    require_catalog(db)
    now = datetime.now(timezone.utc)
    owners = {(kind, sku): count for kind, sku, count in db.execute(
        select(Owned.item_type, Owned.item_id, func.count()).group_by(Owned.item_type, Owned.item_id))}
    owners[shop.CLASSIC] = db.scalar(select(func.count()).select_from(User).where(
        User.deleted_at.is_(None), User.role == "user"))
    items = [{**shop.view(r, now), "owners": owners.get((r.item_type, r.item_id), 0),
              "revenue": r.revenue, "updated_by": r.updated_by, "updated_at": shop.stamp(r.updated_at),
              "unlock_condition": r.unlock_condition} for r in shop.rows(db)]
    return {"items": items, **bounds(), "timezone": settings.app_timezone, "as_of": now}


@router.get("/{kind}/{code}/history")
def history(kind: Kind, code: Code, limit: int = Query(20, ge=1, le=100), offset: int = Query(0, ge=0),
            db: Session = Depends(get_db)):
    require_catalog(db)
    stmt = select(Change).where(Change.item_type == kind, Change.item_id == code).order_by(
        Change.version.desc()).limit(limit + 1).offset(offset)
    records = db.scalars(stmt).all()
    return {"items": [dict(id=r.id, version=r.version, created_at=shop.stamp(r.created_at),
                            old_price=r.old_price, new_price=r.new_price, actor_id=r.actor_id,
                            before=r.before, after=r.after, reason=r.reason) for r in records[:limit]],
            "has_more": len(records) > limit}


def validate(body, key, now):
    if key == shop.CLASSIC and (body.price != 0 or not body.for_sale or body.sale_price is not None):
        raise HTTPException(409, "shop_default_protected")
    sale = (body.sale_price, body.sale_start, body.sale_end)
    if any(value is not None for value in sale):
        if (None in sale or body.sale_price >= body.price or body.sale_end <= body.sale_start
                or body.sale_end <= now):
            raise HTTPException(422, "shop_invalid_offer")
    if key != shop.CLASSIC and any(value is not None and not settings.gold_shop_min_price <= value <= settings.gold_shop_max_price
                                   for value in (body.price, body.sale_price)):
        raise HTTPException(422, "shop_invalid_price")


@router.put("/{kind}/{code}")
def change(kind: Kind, code: Code, body: Edit, admin=Depends(editor)):
    db, actor = admin.db, admin.actor
    require_catalog(db)
    key = kind, code
    existing = db.scalar(select(Change).where(Change.actor_id == actor, Change.request_key == body.request_key))
    values = dict(price=body.price, display_order=body.display_order, for_sale=body.for_sale, sale_price=body.sale_price,
                  sale_start=shop.stamp(body.sale_start), sale_end=shop.stamp(body.sale_end))
    if existing:
        if ((existing.item_type, existing.item_id, existing.version, existing.reason) !=
                (*key, body.version + 1, body.reason) or any(existing.after[k] != v for k, v in values.items())):
            raise HTTPException(409, "shop_key_conflict")
        return existing.after
    shop.seed(db.connection())
    row = db.get(Item, key, with_for_update=True, populate_existing=True)
    if not row:
        raise HTTPException(404, "shop_unknown")
    if row.version != body.version:
        raise HTTPException(409, "shop_stale")
    now = datetime.now(timezone.utc)
    validate(body, key, now)
    before = shop.view(row, now)
    if all(before[k] == v for k, v in values.items()):
        raise HTTPException(409, "shop_unchanged")
    for field in values:
        value = getattr(body, field)
        setattr(row, field, shop.utc(value) if field in ("sale_start", "sale_end") else value)
    row.updated_at, row.updated_by = now, actor
    row.version += 1
    after = shop.view(row, now)
    db.add(Change(item_type=kind, item_id=code, actor_id=actor, request_key=body.request_key,
                  version=row.version, old_price=before["price"], new_price=row.price,
                  before=before, after=after, reason=body.reason, created_at=now))
    audit(db, actor_id=actor, target_id=None, source="api", action="gold_shop_changed",
          before=before, after={**after, "reason": body.reason})
    db.commit()
    return after
