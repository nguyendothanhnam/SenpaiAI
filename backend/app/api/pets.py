from datetime import date, datetime
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Body, Depends, Header, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StrictBool
from sqlalchemy.orm import Session

from ..core.auth import get_current_active_user
from ..core.database import get_db
from ..core.pet_config import NAME_MAX_INPUT_LENGTH
from ..core.pet_shop_config import Slot
from ..models.database import User
from ..services import pet_service, pet_shop
from ..services.rewards_service import RewardsError

router = APIRouter(prefix="/pets", tags=["pets"])


class PetProfile(BaseModel):
    species: Literal["cat", "dog"]
    name: str | None
    enabled: bool
    level: int
    exp: int
    max_exp: int
    level_start_exp: int
    next_level_exp: int | None
    satiety: int
    max_satiety: int
    happiness: int
    max_happiness: int
    mood: Literal["normal", "happy", "hungry", "sleeping"]
    adopted_at: datetime | None
    state_updated_at: datetime | None
    food_price: int
    food_satiety: int
    food_happiness: int
    points_balance: int
    can_feed: bool
    fed_today: bool
    study_ready: bool
    studied_today: bool
    buff_active: bool
    buff_satiety: int
    buff_happiness: int
    daily_exp: int
    buff_exp: int


class PetState(BaseModel):
    day: date
    server_now: datetime
    pet: PetProfile | None


class PetAction(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Adopt(PetAction):
    action: Literal["adopt"]
    species: Literal["cat", "dog"]
    name: str | None = Field(default=None, max_length=NAME_MAX_INPUT_LENGTH)


class Rename(PetAction):
    action: Literal["rename"]
    name: str = Field(max_length=NAME_MAX_INPUT_LENGTH)


class Toggle(PetAction):
    action: Literal["set_enabled"]
    enabled: StrictBool


class Feed(PetAction):
    action: Literal["feed"]
    day: date


class ClaimStudy(PetAction):
    action: Literal["claim_study"]
    day: date


class ItemUse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    item_id: str = Field(min_length=1, max_length=40)
    day: date


class Purchase(ItemUse):
    expected_price: int = Field(gt=0, strict=True)


class EquipmentUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    item_id: str | None = Field(min_length=1, max_length=40)


RequestKey = Annotated[UUID, Header(alias="Idempotency-Key")]


def _require_account(account_id: int, current_user: User):
    # The expected account binds a queued client action to the session that created it.
    if account_id != current_user.id:
        raise HTTPException(status_code=403, detail={"code": "pet_account_changed"})


@router.get("/{account_id}", response_model=PetState)
def get_pet(account_id: int, current_user: User = Depends(get_current_active_user), db: Session = Depends(get_db)):
    _require_account(account_id, current_user)
    return pet_service.state(db, account_id)


@router.post("/{account_id}/actions", response_model=PetState)
def apply_action(
    account_id: int,
    payload: Annotated[Adopt | Rename | Toggle | Feed | ClaimStudy, Body(discriminator="action")],
    current_user: User = Depends(get_current_active_user),
    db: Session = Depends(get_db),
):
    _require_account(account_id, current_user)
    try:
        if isinstance(payload, Adopt):
            result = pet_service.adopt(db, account_id, payload.species, payload.name)
        elif isinstance(payload, Rename):
            result = pet_service.rename(db, account_id, payload.name)
        elif isinstance(payload, Toggle):
            result = pet_service.set_enabled(db, account_id, payload.enabled)
        elif isinstance(payload, Feed):
            result = pet_service.feed(db, account_id, payload.day)
        else:
            result = pet_service.claim_study(db, account_id, payload.day)
        db.commit()
    except RewardsError as exc:
        db.rollback()
        raise HTTPException(status_code=exc.status_code, detail={"code": exc.code}) from exc
    except Exception:
        db.rollback()
        raise
    return result


def _write(db: Session, operation, *args):
    try:
        result = operation(db, *args)
        db.commit()
        return result
    except RewardsError as exc:
        db.rollback()
        raise HTTPException(status_code=exc.status_code, detail={"code": exc.code}) from exc
    except Exception:
        db.rollback()
        raise


@router.get("/{account_id}/shop")
def shop(account_id: int, user: User = Depends(get_current_active_user), db: Session = Depends(get_db)):
    _require_account(account_id, user)
    return pet_shop.snapshot(db, account_id)


@router.get("/{account_id}/inventory")
def inventory(account_id: int, user: User = Depends(get_current_active_user), db: Session = Depends(get_db)):
    _require_account(account_id, user)
    return pet_shop.snapshot(db, account_id, owned_only=True)


@router.post("/{account_id}/purchases")
def purchase(
    account_id: int, body: Purchase, request_key: RequestKey,
    user: User = Depends(get_current_active_user), db: Session = Depends(get_db),
):
    _require_account(account_id, user)
    return _write(db, pet_shop.purchase, account_id, body.item_id, body.day, body.expected_price, request_key)


@router.post("/{account_id}/feed")
def feed_from_inventory(
    account_id: int, body: ItemUse, request_key: RequestKey,
    user: User = Depends(get_current_active_user), db: Session = Depends(get_db),
):
    _require_account(account_id, user)
    return _write(db, pet_shop.feed_item, account_id, body.item_id, body.day, request_key)


@router.put("/{account_id}/equipment/{slot}")
def update_equipment(
    account_id: int, slot: Slot, body: EquipmentUpdate,
    user: User = Depends(get_current_active_user), db: Session = Depends(get_db),
):
    _require_account(account_id, user)
    return _write(db, pet_shop.equip, account_id, slot, body.item_id)
