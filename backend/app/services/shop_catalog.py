"""Lifecycle checks run in the same transaction/lock as price or wallet changes."""
from dataclasses import replace
from datetime import datetime, timezone
from typing import Annotated, Literal

from fastapi import HTTPException
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator
from sqlalchemy import func, inspect, select

from ..core import pet_shop_config as policy
from ..core.config import settings
from ..models import database as m
from ..models.ai_package import Confirmed, Reason
from . import gold_shop as shop, shop_media
from .admin_access import audit
from .admin_audit import safe_text

Number = Annotated[int, Field(strict=True, ge=0, le=2_147_483_647)]
Code = Annotated[str, Field(pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$", max_length=40)]
RequestKey = Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{8,64}$")]
Status = Literal["draft", "selling", "archived"]
PET_KINDS = ("food", "outfit", "buff")


class Translation(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: Annotated[str, StringConstraints(min_length=1, max_length=80)]
    description: Annotated[str, StringConstraints(min_length=1, max_length=500)]

    @field_validator("name", "description")
    @classmethod
    def plain(cls, value):
        if any(ord(c) < 32 or c in "<>\u007f\u202e\u202d" for c in value) or safe_text(value) != value:
            raise ValueError("shop_invalid_text")
        return value


class Locales(BaseModel):
    model_config = ConfigDict(extra="forbid")
    vi: Translation
    en: Translation


class Change(Confirmed):
    request_key: RequestKey
    reason: Reason


class NewItem(Change):
    item_id: Code
    item_type: Literal["background", "food", "outfit", "buff"]
    template: str | None = Field(None, max_length=40)
    translations: Locales
    price: Number
    display_order: Number
    status: Status
    image: str = Field(max_length=shop_media.MAX_BODY)
    digest: str = Field(pattern=r"^[a-f0-9]{64}$")


class Transition(Change):
    version: Number
    owners: Number
    operation: Literal["archive", "restore", "publish", "delete"]
    typed_code: str | None = Field(None, max_length=64)


def schema_ready(db):
    return inspect(db.connection()).has_table(m.GoldShopContent.__tablename__)


def builtins():
    return {item["item_id"] for item in shop.defaults()} | set(policy.PET_CATALOG)


def validate_new(db, body):
    if body.item_id in builtins() or db.scalar(select(m.GoldShopCode.item_id).where(
            m.GoldShopCode.item_id == body.item_id).limit(1)) or db.scalar(select(m.GoldShopItem.item_id).where(
            m.GoldShopItem.item_id == body.item_id).limit(1)):
        raise HTTPException(409, "shop_duplicate")
    template = policy.PET_CATALOG.get(body.template)
    if body.item_type == "background":
        if body.template is not None:
            raise HTTPException(422, "shop_invalid_template")
    elif not template or template.kind != body.item_type or not template.enabled:
        raise HTTPException(422, "shop_invalid_template")
    check_price(body.item_type, body.price)


def check_price(kind, price):
    minimum = max(settings.gold_shop_min_price, int(kind in PET_KINDS))
    if price is not None and not minimum <= price <= settings.gold_shop_max_price:
        raise HTTPException(422, "shop_invalid_price")


def can_remove(db, row, owners, info):
    if info is None or row.item_id in builtins():
        return "builtin"
    if owners:
        return "owned"
    code, kind = row.item_id, row.item_type
    sku = db.get(m.GoldShopCode, (kind, code))
    if not sku or sku.purchased or row.revenue or db.scalar(select(m.PointTransaction.id).where(
            m.PointTransaction.ref_type.in_(["purchase", "pet_purchase"]),
            m.PointTransaction.ref_id == code).limit(1)):
        return "transactions"
    if kind == "background":
        used = db.scalar(select(m.UserGameProfile.user_id).where(m.UserGameProfile.active_background_id == code).limit(1))
    else:
        used = db.scalar(select(m.PetEvent.id).where(m.PetEvent.source == "purchase", m.PetEvent.source_id == code).limit(1))
        if used is None:
            used = db.scalar(select(m.PetEquipment.user_id).where(m.PetEquipment.item_id == code).limit(1))
    return "transactions" if used is not None else None


def owners_for(db, row):
    if row.item_type in PET_KINDS:
        return db.scalar(select(func.count()).select_from(m.PetInventory).where(
            m.PetInventory.item_id == row.item_id, m.PetInventory.quantity > 0))
    return db.scalar(select(func.count()).select_from(m.UserUnlockedItem).where(
        m.UserUnlockedItem.item_type == row.item_type, m.UserUnlockedItem.item_id == row.item_id))


def details(row, info):
    status = info.status if info else "selling" if row.for_sale else "archived"
    return {"status": status, "builtin": info is None, **(shop.presentation_data(info) if info else {})}


def history_view(row, info, now):
    snapshot = {**shop.view(row, now), **details(row, info)}
    snapshot.pop("image_key", None)
    return snapshot


def record(db, actor, body, row, before, after, action, owners, now):
    reason = safe_text(body.reason)
    after = {**after, "operation": action}
    db.add(m.GoldShopChange(item_type=row.item_type, item_id=row.item_id, actor_id=actor,
                             request_key=body.request_key, version=row.version, old_price=before.get("price", row.price),
                             new_price=row.price, before=before, after=after, reason=reason, created_at=now))
    summary = after if action != "delete" else {"item_id": row.item_id, "item_type": row.item_type, "status": "deleted"}
    audit(db, actor_id=actor, target_id=None, source="api", action="gold_shop_changed", before=before or None,
          after={**summary, "owners": owners, "operation": action, "reason": reason})


def create(admin, body, image):
    db = admin.db
    validate_new(db, body)
    now = datetime.now(timezone.utc)
    row = m.GoldShopItem(item_type=body.item_type, item_id=body.item_id, display_order=body.display_order,
                         price=body.price, for_sale=body.status == "selling", version=1, revenue=0,
                         name_key="", description_key="", updated_at=now, updated_by=admin.actor)
    db.add(m.GoldShopCode(item_id=row.item_id, item_type=row.item_type))
    db.add(row)
    db.flush()
    key = shop_media.store(image)
    try:
        info = m.GoldShopContent(item_id=row.item_id, item_type=row.item_type, template=body.template,
                                  status=body.status, translations=body.translations.model_dump(), image_key=key)
        db.add(info)
        db.flush()
        snapshot = history_view(row, info, now)
        record(db, admin.actor, body, row, {}, snapshot, "create", 0, now)
        db.commit()
    except Exception:
        db.rollback()
        shop_media.remove(key)
        raise
    return {**snapshot, "image_key": key}


def transition(admin, kind, code, body):
    db = admin.db
    row = shop.find(db, kind, code, purchase=True)
    if not row:
        raise HTTPException(404, "shop_unknown")
    info = db.get(m.GoldShopContent, code)
    if (kind, code) == shop.CLASSIC or info and info.item_type != kind:
        raise HTTPException(409, "shop_default_protected")
    owners = owners_for(db, row)
    if body.version != row.version or owners != body.owners:
        raise HTTPException(409, "shop_stale")
    now = datetime.now(timezone.utc)
    before = history_view(row, info, now)
    action = body.operation
    key = None
    row.version += 1
    if action == "delete":
        if body.typed_code != code:
            raise HTTPException(422, "shop_confirm_code")
        block = can_remove(db, row, owners, info)
        if block:
            raise HTTPException(409, "shop_protected_" + block)
        key = info.image_key
        db.get(m.GoldShopCode, (kind, code)).pending_removal = key
        db.delete(info)
        db.flush()
        db.delete(row)
        after = {}
    else:
        expected = {"archive": ("selling", "draft"), "restore": ("archived",), "publish": ("draft",)}
        if before["status"] not in expected[action]:
            raise HTTPException(409, "shop_stale")
        if action != "archive":
            check_price(kind, row.price)
            check_price(kind, row.sale_price)
            if info and kind in PET_KINDS and not policy.PET_CATALOG[info.template].enabled:
                raise HTTPException(409, "shop_invalid_template")
            if info and not shop_media.path(info.image_key).is_file():
                raise HTTPException(409, "shop_image_missing")
        row.for_sale = action != "archive"
        if info:
            info.status = "selling" if row.for_sale else "archived"
        row.updated_at, row.updated_by = now, admin.actor
        after = history_view(row, info, now)
    record(db, admin.actor, body, row, before, after, action, owners, now)
    db.commit()
    if key:
        finish_removal(db, kind, code)
    return {"item_id": code, "deleted": bool(key)}


def finish_removal(db, kind, code):
    """A retry can finish a failed unlink without deleting another row or duplicating the audit."""
    sku = db.get(m.GoldShopCode, (kind, code))
    if sku and sku.pending_removal:
        shop_media.remove(sku.pending_removal)
        sku.pending_removal = None
        db.commit()


def pet_row(db, item_id, *, buying=False):
    if item_id in policy.PET_CATALOG or not shop.available(db):
        return None
    kind = db.scalar(select(m.GoldShopContent.item_type).where(m.GoldShopContent.item_id == item_id))
    if kind not in PET_KINDS:
        return None
    return shop.find(db, kind, item_id, purchase=buying)


def pet_item(db, item_id, *, buying=False):
    standard = policy.PET_CATALOG.get(item_id)
    if standard:
        return standard
    row = pet_row(db, item_id, buying=buying)
    if not row or (buying and not row.for_sale):
        return None
    info = db.get(m.GoldShopContent, item_id)
    if not info:
        return None
    template = policy.PET_CATALOG.get(info.template)
    if info.status == "draft" or not template or template.kind != row.item_type:
        return None
    return replace(template, price=shop.effective(row, datetime.now(timezone.utc)),
                   name_vi=info.translations["vi"]["name"], name_ja="")
