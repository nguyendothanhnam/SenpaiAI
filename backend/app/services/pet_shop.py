"""Companion purchases, stock and equipment. The appearance shop is independent."""

from dataclasses import asdict
from datetime import date
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..core import pet_config, pet_shop_config as policy
from ..models.database import PetEquipment, PetEvent, PetInventory, PointTransaction, UserGameProfile, UserPet
from . import gold_shop, shop_catalog, pet_buffs, pet_service
from .rewards_service import RewardsError, award_points


def _error(code: str, status: int = 409):
    raise RewardsError(code, status, code)


def _active_pet(db: Session, user_id: int) -> UserPet:
    pet = pet_service.lock_pet(db, user_id)
    if pet is None:
        _error("pet_not_adopted", 404)
    return pet


def _enabled(pet: UserPet):
    if not pet.enabled:
        _error("pet_paused")


def _find_item(db, item_id: str, *, buying=False) -> policy.Item:
    item = shop_catalog.pet_item(db, item_id, buying=buying)
    if item is None:
        _error("pet_item_not_found", 404)
    if not item.enabled:
        _error("pet_item_disabled")
    return item


def _eligible(pet: UserPet | None, item: policy.Item, days: int) -> bool:
    return pet is not None and pet.exp >= pet_config.level_threshold(item.min_level) and days >= item.min_study_days


def _study_days(db: Session, user_id: int) -> int:
    return db.scalar(select(func.count(func.distinct(PetEvent.app_day))).where(
        PetEvent.user_id == user_id, PetEvent.source == "daily",
    ))


def _orders_today(db: Session, user_id: int, day: date) -> int:
    return db.scalar(select(func.count(PetEvent.id)).where(
        PetEvent.user_id == user_id, PetEvent.app_day == day, PetEvent.source == "purchase",
    ))


def _balance(db: Session, user_id: int) -> int:
    return db.scalar(select(UserGameProfile.points_balance).where(UserGameProfile.user_id == user_id)) or 0


def snapshot(db: Session, user_id: int, *, owned_only: bool = False) -> dict:
    _, day = pet_service._clock()
    pet = db.get(UserPet, user_id)
    balance = _balance(db, user_id)
    days = _study_days(db, user_id)
    orders_left = max(0, policy.DAILY_ORDERS - _orders_today(db, user_id, day))
    inventory = dict(db.execute(select(PetInventory.item_id, PetInventory.quantity).where(
        PetInventory.user_id == user_id,
    )).all())
    equipped = dict(db.execute(select(PetEquipment.slot, PetEquipment.item_id).where(
        PetEquipment.user_id == user_id,
    )).all())
    buffs = pet_buffs.effective(db, pet)
    enabled = bool(pet and pet.enabled)
    items = []
    catalog = dict(policy.PET_CATALOG)
    details = gold_shop.content_map(db)
    if details:
        ordered = {}
        rows = gold_shop.rows(db)
        for row in rows:
            if row.item_type not in shop_catalog.PET_KINDS:
                continue
            info = details.get(row.item_id)
            if not info or info.status == "draft" or (not row.for_sale and not inventory.get(row.item_id)):
                continue
            product = shop_catalog.pet_item(db, row.item_id)
            if product:
                ordered[row.item_id] = product
        catalog.update(ordered)
        priority = {row.item_id: row.display_order for row in rows if row.item_id in ordered}
        initial = {code: (index + 1) * 10 for index, code in enumerate(policy.PET_CATALOG)}
        catalog = dict(sorted(catalog.items(), key=lambda pair: priority.get(pair[0], initial.get(pair[0], 0))))
    for item_id, item in catalog.items():
        quantity = inventory.get(item_id, 0)
        if owned_only and not quantity:
            continue
        unlocked = _eligible(pet, item, days)
        eligible = enabled and item.enabled and unlocked
        info = details.get(item_id)
        if info and info.status != "selling":
            eligible = False
        items.append({
            **({**gold_shop.presentation_data(info), "for_sale": info.status == "selling"} if info else {}),
            "id": item_id, "name_vi": item.name_vi, "name_ja": item.name_ja, "kind": item.kind,
            "price": item.price, "slot": item.slot, "enabled": item.enabled, "unlocked": unlocked,
            "eligible": eligible, "min_level": item.min_level, "min_study_days": item.min_study_days,
            "effects": asdict(item.effects), "owned": quantity > 0, "quantity": quantity,
            "max_stock": item.max_stock, "equipped": equipped.get(item.slot) == item_id,
            "missing_gold": max(0, item.price - balance),
            "can_purchase": eligible and quantity < item.max_stock and bool(orders_left) and balance >= item.price,
        })
    return {
        "day": day, "points_balance": balance, "pet_enabled": enabled, "study_days": days,
        "orders_remaining": orders_left, "equipped": equipped, "items": items,
        "buffs": {"pet_exp_percent": buffs.exp_percent, "minigame_gold": buffs.gold,
                  "next_study_exp": pet.food_exp_bonus if pet and enabled and pet.food_exp_day == day else 0,
                  "duration_bonus_seconds": buffs.seconds},
        "limits": {"meals_per_day": 1, "minigame_gold_uses_per_day": 1, "timer_uses_per_day": 1,
                   "pet_bonus_exp_per_day": pet_config.DAILY_BONUS_EXP_CAP, "orders_per_day": policy.DAILY_ORDERS,
                   "equipped_exp_percent": policy.MAX_EQUIPPED_EXP_PERCENT, "minigame_gold": policy.MAX_MINIGAME_GOLD,
                   "duration_bonus_seconds": policy.MAX_MINIGAME_SECONDS},
    }


def _existing(
    db: Session, key: str, source: str, item_id: str, day: date, gold_delta: int = 0,
) -> PetEvent | None:
    event = db.scalar(select(PetEvent).where(PetEvent.idempotency_key == key))
    if event and (event.source, event.source_id, event.app_day, event.gold_delta) != (source, item_id, day, gold_delta):
        _error("pet_request_conflict")
    return event


def purchase(
    db: Session, user_id: int, item_id: str, day: date, expected_price: int, request_id: UUID,
) -> dict:
    # Wallet before pet. Interior operations never acquire a wallet after locking a pet.
    wallet = db.scalar(select(UserGameProfile.user_id).where(UserGameProfile.user_id == user_id).with_for_update())
    pet = _active_pet(db, user_id)
    now, today = pet_service._clock()
    key = f"pet-op:{user_id}:{request_id}"
    existing = _existing(db, key, "purchase", item_id, day, -expected_price)
    stock = db.get(PetInventory, (user_id, item_id))
    if existing is None:
        _enabled(pet)
        if day != today:
            _error("pet_day_changed")
        item = _find_item(db, item_id, buying=True)
        if expected_price != item.price:
            _error("pet_price_changed")
        if not _eligible(pet, item, _study_days(db, user_id)):
            _error("pet_item_locked")
        if stock is not None and stock.quantity >= item.max_stock:
            _error("pet_already_owned" if item.kind == "outfit" else "pet_stock_full")
        if _orders_today(db, user_id, today) >= policy.DAILY_ORDERS:
            _error("pet_order_limit")
        if wallet is None:
            _error("insufficient_points", 400)
        row = shop_catalog.pet_row(db, item_id)
        if row:
            row.revenue += item.price
            gold_shop.mark_purchase(db, row)
        tx = award_points(db, user_id, -item.price, "pet_purchase", "pet_purchase", item_id, key)
        if stock is None:
            stock = PetInventory(user_id=user_id, item_id=item_id, quantity=0)
            db.add(stock)
        stock.quantity += 1
        db.add(PetEvent(
            user_id=user_id, source="purchase", source_id=item_id, app_day=today, created_at=now,
            idempotency_key=key, base_exp=0, bonus_exp=0, eligible_base_exp=0, gold_delta=-item.price,
        ))
        db.flush()
    else:
        tx = db.scalar(select(PointTransaction).where(PointTransaction.idempotency_key == key))
    return {
        "item_id": item_id, "quantity": stock.quantity if stock else 0, "charged": expected_price,
        "points_balance": _balance(db, user_id), "transaction_id": tx.id, "replayed": existing is not None,
    }


def feed_item(db: Session, user_id: int, item_id: str, day: date, request_id: UUID) -> dict:
    pet = _active_pet(db, user_id)
    now, today = pet_service._clock()
    key = f"pet-op:{user_id}:{request_id}"
    existing = _existing(db, key, "food_item", item_id, day)
    stock = db.get(PetInventory, (user_id, item_id))
    if existing is None:
        _enabled(pet)
        if day != today:
            _error("pet_day_changed")
        if pet.last_fed_date and pet.last_fed_date >= day:
            _error("pet_already_fed")
        item = _find_item(db, item_id)
        if item.kind != "food":
            _error("pet_item_not_food")
        if stock is None or stock.quantity < 1:
            _error("pet_item_not_owned")
        stats = pet_service.meal_stats(pet, now)
        effect = item.effects
        pet_service.apply_meal(pet, now, day, stats, effect.satiety, effect.happiness, effect.next_study_exp)
        pet_buffs.spend_one(db, stock)
        db.add(PetEvent(
            user_id=user_id, source="food_item", source_id=item_id, app_day=day, created_at=now,
            idempotency_key=key, base_exp=0, bonus_exp=0, eligible_base_exp=0, gold_delta=0,
        ))
        db.flush()
    return {
        **pet_service.state(db, user_id, now), "item_id": item_id, "quantity": stock.quantity if stock else 0,
        "replayed": existing is not None,
    }


def equip(db: Session, user_id: int, slot: policy.Slot, item_id: str | None) -> dict:
    pet = _active_pet(db, user_id)
    _enabled(pet)
    current = db.get(PetEquipment, (user_id, slot))
    if item_id is None:
        if current:
            db.delete(current)
    else:
        item = _find_item(db, item_id)
        if item.slot != slot:
            _error("pet_wrong_slot")
        stock = db.get(PetInventory, (user_id, item_id))
        if stock is None or stock.quantity < 1:
            _error("pet_item_not_owned")
        if current is None:
            db.add(PetEquipment(user_id=user_id, slot=slot, item_id=item_id))
        else:
            current.item_id = item_id
    db.flush()
    return snapshot(db, user_id, owned_only=True)
