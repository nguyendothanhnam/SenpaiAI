"""Administrative catalog, product lifecycle and retained price history."""
from typing import Annotated
from datetime import datetime, timezone

from fastapi import APIRouter, Request, Depends, HTTPException, Path, Query
from starlette.concurrency import run_in_threadpool
from pydantic import ValidationError, AwareDatetime, Field, StrictBool
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .admin_ai import limit_admin_reads
from .admin_ai_packages import PackageRoute, editor
from ..core.config import settings
from ..core.database import get_db
from ..models.ai_package import Confirmed, Reason
from ..models.database import GoldShopContent, PetInventory, GoldShopItem as Item, GoldShopChange as Change, UserUnlockedItem as Owned, User
from ..services import gold_shop as shop, shop_catalog as catalog, shop_media as media
from ..services.admin_access import audit
from ..services.admin_audit import safe_text

router = APIRouter(prefix="/api/admin/ai/shop", tags=["admin-shop"], include_in_schema=False,
                   route_class=PackageRoute, dependencies=[Depends(limit_admin_reads)])
Kind = Annotated[str, Path(pattern=r"^[a-z][a-z0-9_-]{0,31}$")]
Code = Annotated[str, Path(pattern=r"^[a-z0-9][a-z0-9_-]{0,63}$")]
Gold = Annotated[int, Field(strict=True, ge=0, le=2_147_483_647)]


class Edit(Confirmed):
    translations: catalog.Locales | None = None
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
    if not shop.available(db) or not catalog.schema_ready(db):
        raise HTTPException(503, "shop_migration_required")


@router.get("")
def inventory(db: Session = Depends(get_db)):
    require_catalog(db)
    now = datetime.now(timezone.utc)
    owners = {(kind, sku): count for kind, sku, count in db.execute(
        select(Owned.item_type, Owned.item_id, func.count()).group_by(Owned.item_type, Owned.item_id))}
    owners[shop.CLASSIC] = db.scalar(select(func.count()).select_from(User).where(
        User.deleted_at.is_(None), User.role == "user"))
    details = shop.content_map(db)
    if details:
        counts = db.execute(select(PetInventory.item_id, func.count()).where(
            PetInventory.quantity > 0).group_by(PetInventory.item_id))
        for code, count in counts:
            if code in details and details[code].item_type in catalog.PET_KINDS:
                owners[details[code].item_type, code] = count
    items = [{**shop.view(r, now), **catalog.details(r, details.get(r.item_id)),
              "blocked": catalog.can_remove(db, r, owners.get((r.item_type, r.item_id), 0), details.get(r.item_id)), "owners": owners.get((r.item_type, r.item_id), 0),
              "revenue": r.revenue, "updated_by": r.updated_by, "updated_at": shop.stamp(r.updated_at),
              "unlock_condition": r.unlock_condition} for r in shop.rows(db)]
    templates = [{"code": code, "kind": item.kind, "slot": item.slot, "effects": vars(item.effects),
                  "min_level": item.min_level, "min_study_days": item.min_study_days}
                 for code, item in catalog.policy.PET_CATALOG.items() if item.enabled]
    return {"items": items, "templates": templates, **bounds(), "timezone": settings.app_timezone, "as_of": now}


@router.get("/{kind}/{code}/history")
def history(kind: Kind, code: Code, limit: int = Query(20, ge=1, le=100), offset: int = Query(0, ge=0),
            db: Session = Depends(get_db)):
    require_catalog(db)
    stmt = select(Change).where(Change.item_type == kind, Change.item_id == code).order_by(
        Change.version.desc()).limit(limit + 1).offset(offset)
    records = db.scalars(stmt).all()
    return {"items": [dict(id=r.id, version=r.version, created_at=shop.stamp(r.created_at),
                            old_price=r.old_price, new_price=r.new_price, actor_id=r.actor_id,
                            before=r.before, after=r.after, reason=safe_text(r.reason)) for r in records[:limit]],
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
    reason = safe_text(body.reason)
    existing = db.scalar(select(Change).where(Change.actor_id == actor, Change.request_key == body.request_key))
    values = dict(price=body.price, display_order=body.display_order, for_sale=body.for_sale, sale_price=body.sale_price,
                  sale_start=shop.stamp(body.sale_start), sale_end=shop.stamp(body.sale_end))
    if body.translations is not None:
        values["translations"] = body.translations.model_dump()
    if existing:
        if existing.after.get("operation", "edit") != "edit":
            raise HTTPException(409, "shop_key_conflict")
        if kind == "theme" and "display_order" in existing.after:
            values["display_order"] = existing.after["display_order"]
        if ((existing.item_type, existing.item_id, existing.version, existing.reason) !=
                (*key, body.version + 1, reason) or any(existing.after.get(k) != v for k, v in values.items())):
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
    if kind == "theme":
        # Legacy clients have a mandatory display_order field. Theme order comes from the client bundle.
        values["display_order"] = row.display_order
    info = db.get(GoldShopContent, code)
    if info and body.for_sale != row.for_sale:
        raise HTTPException(409, "shop_use_transition")
    if not info and body.translations is not None:
        raise HTTPException(409, "shop_protected_builtin")
    catalog.check_price(kind, body.sale_price)
    if kind in catalog.PET_KINDS:
        catalog.check_price(kind, body.price)
    before = catalog.history_view(row, info, now)
    if all(before.get(k) == v for k, v in values.items()):
        raise HTTPException(409, "shop_unchanged")
    for field in values:
        if field == "translations":
            info.translations = values[field]
            continue
        if kind == 'theme' and field == 'display_order':
            continue
        value = getattr(body, field)
        setattr(row, field, shop.utc(value) if field in ("sale_start", "sale_end") else value)
    row.updated_at, row.updated_by = now, actor
    row.version += 1
    after = catalog.history_view(row, info, now)
    catalog.record(db, actor, body, row, before, after, "edit", catalog.owners_for(db, row), now)
    db.commit()
    return after


@router.post("/preview")
async def preview(request: Request, admin=Depends(editor)):
    require_catalog(admin.db)
    await run_in_threadpool(media.reserve, admin)
    return await run_in_threadpool(media.preview, await media.bounded(request, media.MAX_BYTES))


@router.get("/{kind}/{code}/preview")
def existing_preview(kind: Kind, code: Code, db: Session = Depends(get_db)):
    require_catalog(db)
    import base64
    info = db.get(GoldShopContent, code)
    if not info or info.item_type != kind:
        raise HTTPException(404, "shop_unknown")
    try:
        return {"image": base64.b64encode(media.path(info.image_key).read_bytes()).decode("ascii")}
    except OSError as exc:
        raise HTTPException(404, "shop_image_missing") from exc


def previous_request(admin, body):
    return admin.db.scalar(select(Change).where(Change.actor_id == admin.actor,
                                                Change.request_key == body.request_key))


@router.post("/items", status_code=201)
async def create_item(request: Request, admin=Depends(editor)):
    # Enforce a hard byte limit before parsing the JSON/base64 envelope.
    require_catalog(admin.db)
    await run_in_threadpool(media.reserve, admin)
    raw = await media.bounded(request, media.MAX_BODY)
    try:
        body = catalog.NewItem.model_validate_json(raw)
    except ValidationError:
        raise HTTPException(422, "shop_invalid_form") from None
    image = await run_in_threadpool(media.decode, body.image, body.digest)

    def publish():
        from ..services.admin_access import lock_access_changes
        lock_access_changes(admin.db)
        if not admin.db.scalar(select(User.id).where(User.id == admin.actor, User.role == "admin",
                                                    User.is_active.is_(True), User.deleted_at.is_(None))):
            raise HTTPException(403, "forbidden")
        previous = previous_request(admin, body)
        if previous:
            if (previous.item_id, previous.item_type, previous.version) != (body.item_id, body.item_type, 1):
                raise HTTPException(409, "shop_key_conflict")
            if (previous.after.get("translations") != body.translations.model_dump() or
                    previous.after.get("price") != body.price or previous.after.get("status") != body.status or
                    previous.after.get("display_order") != body.display_order or previous.after.get("template") != body.template or
                    previous.reason != safe_text(body.reason)):
                raise HTTPException(409, "shop_key_conflict")
            return previous.after
        return catalog.create(admin, body, image)
    return await run_in_threadpool(publish)


@router.post("/{kind}/{code}/transition")
def transition(kind: Kind, code: Code, body: catalog.Transition, admin=Depends(editor)):
    require_catalog(admin.db)
    previous = previous_request(admin, body)
    if previous:
        if (previous.item_type, previous.item_id, previous.version, previous.reason) != (
                kind, code, body.version + 1, safe_text(body.reason)) or previous.after.get("operation") != body.operation:
            raise HTTPException(409, "shop_key_conflict")
        if body.operation == "delete":
            if body.typed_code != code:
                raise HTTPException(422, "shop_confirm_code")
            catalog.finish_removal(admin.db, kind, code)
        return {"item_id": code, "deleted": body.operation == "delete"}
    return catalog.transition(admin, kind, code, body)
