"""Compute and consume server-owned effects under the caller's pet lock."""

from dataclasses import dataclass
from datetime import date, datetime

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..core import pet_shop_config as policy
from .shop_catalog import pet_item
from ..models.database import PetEquipment, PetEvent, PetInventory, UserPet


@dataclass(frozen=True)
class EquippedBuffs:
    exp_percent: int = 0
    gold: int = 0
    seconds: int = 0
    charm_id: str | None = None
    timer_id: str | None = None


def effective(db: Session, pet: UserPet | None) -> EquippedBuffs:
    if pet is None or not pet.enabled:
        return EquippedBuffs()
    rows = db.execute(
        select(PetEquipment.slot, PetInventory.item_id)
        .join(PetInventory, (PetInventory.user_id == PetEquipment.user_id)
              & (PetInventory.item_id == PetEquipment.item_id))
        .where(PetEquipment.user_id == pet.user_id, PetInventory.quantity > 0)
    )
    equipped = {}
    for slot, item_id in rows:
        item = pet_item(db, item_id)
        if item and item.enabled and item.slot == slot:
            equipped[slot] = (item_id, item.effects)
    charm_id, charm = equipped.get("charm", (None, policy.Effects()))
    timer_id, timer = equipped.get("timer", (None, policy.Effects()))
    return EquippedBuffs(
        exp_percent=min(policy.MAX_EQUIPPED_EXP_PERCENT,
                        sum(max(0, effects.pet_exp_percent) for _, effects in equipped.values())),
        gold=max(0, min(policy.MAX_MINIGAME_GOLD, charm.minigame_gold)),
        seconds=max(0, min(policy.MAX_MINIGAME_SECONDS, timer.minigame_seconds)),
        charm_id=charm_id,
        timer_id=timer_id,
    )


def spend_one(db: Session, stock: PetInventory, slot: policy.Slot | None = None):
    stock.quantity -= 1
    if slot and not stock.quantity:
        current = db.get(PetEquipment, (stock.user_id, slot))
        if current and current.item_id == stock.item_id:
            db.delete(current)


def consume_round_buff(
    db: Session, pet: UserPet | None, item_id: str | None, slot: policy.Slot,
    receipt: str, app_day: date, now: datetime,
) -> bool:
    """Allow at most one consumption of each round effect per app day."""
    if pet is None or not pet.enabled or not item_id:
        return False
    item = pet_item(db, item_id)
    if not item or item.slot != slot or not item.enabled:
        return False
    stock = db.get(PetInventory, (pet.user_id, item_id))
    if stock is None or stock.quantity < 1:
        return False
    source = "gold_buff" if slot == "charm" else "timer_buff"
    if db.scalar(select(PetEvent.id).where(
        PetEvent.user_id == pet.user_id, PetEvent.app_day == app_day, PetEvent.source == source,
    ).limit(1)) is not None:
        return False
    spend_one(db, stock, slot)
    db.add(PetEvent(
        user_id=pet.user_id, source=source, source_id=receipt, app_day=app_day, created_at=now,
        idempotency_key=f"pet-{source}:{receipt}", base_exp=0, bonus_exp=0, eligible_base_exp=0, gold_delta=0,
    ))
    db.flush()
    return True
