from bisect import bisect_right
from datetime import date, datetime, timedelta, timezone
from decimal import Decimal
from unicodedata import category, normalize
from zoneinfo import ZoneInfo

from sqlalchemy import select, update
from sqlalchemy.dialects.postgresql import insert as postgres_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.orm import Session

from ..core import pet_config as policy
from ..core.config import settings
from ..models.database import DailyTask, PetEvent, PointTransaction, UserGameProfile, UserPet
from . import pet_buffs
from .rewards_service import RewardsError, award_points


def _clock() -> tuple[datetime, date]:
    now = datetime.now(timezone.utc)
    return now, app_day(now)


def app_day(now: datetime) -> date:
    return _utc(now).astimezone(ZoneInfo(settings.app_timezone)).date()


def _utc(at: datetime) -> datetime:
    return at.replace(tzinfo=timezone.utc) if at.tzinfo is None else at.astimezone(timezone.utc)


def _error(code: str, status_code: int = 409):
    raise RewardsError(code, status_code, code)


def _pet_name(value: str) -> str:
    name = normalize("NFC", value).strip(" ")
    kinds = [category(character)[0] for character in name]
    if (
        not 1 <= len(name) <= policy.NAME_MAX_LENGTH
        or not any(kind in "LN" for kind in kinds)
        or any(kind not in "LMN" and character not in policy.NAME_SEPARATORS
               for character, kind in zip(name, kinds))
    ):
        _error("pet_invalid_name", 422)
    return name


def _care(pet: UserPet, now: datetime) -> tuple[Decimal, Decimal, bool]:
    snapshot_at = _utc(pet.state_updated_at) if pet.state_updated_at else now
    interacted_at = _utc(pet.last_interaction_at) if pet.last_interaction_at else snapshot_at
    stops_at = interacted_at + timedelta(hours=policy.SLEEP_AFTER_HOURS)
    effective_now = max(now, snapshot_at) if pet.enabled else snapshot_at
    elapsed = max(timedelta(), min(effective_now, stops_at) - snapshot_at)
    days = Decimal(str(elapsed.total_seconds())) / Decimal(str(timedelta(days=1).total_seconds()))
    satiety = pet.satiety_value if pet.satiety_value is not None else Decimal(pet.satiety)
    happiness = Decimal(pet.happiness)
    return (
        max(Decimal(policy.MIN_SATIETY), min(policy.MAX_STAT, satiety - days * policy.SATIETY_LOSS_PER_DAY)),
        max(Decimal(policy.MIN_HAPPINESS), min(policy.MAX_STAT, happiness - days * policy.HAPPINESS_LOSS_PER_DAY)),
        effective_now >= stops_at,
    )


def _well_fed(satiety: Decimal, happiness: Decimal) -> bool:
    return satiety >= policy.HAPPY_SATIETY and happiness >= policy.HAPPY_HAPPINESS


def _mood(satiety: Decimal, happiness: Decimal, sleeping: bool) -> str:
    if sleeping:
        return "sleeping"
    if satiety < policy.HUNGRY_BELOW:
        return "hungry"
    return "happy" if _well_fed(satiety, happiness) else "normal"


def _snapshot(pet: UserPet, now: datetime, satiety: Decimal, happiness: Decimal, *, interact: bool):
    if pet.state_updated_at:
        now = max(now, _utc(pet.state_updated_at))
    pet.state_updated_at = now
    pet.satiety_value = min(policy.MAX_STAT, satiety)
    pet.satiety = int(pet.satiety_value)
    pet.happiness = min(policy.MAX_STAT, happiness)
    if interact:
        pet.last_interaction_at = now


def _daily_pending(db: Session, pet: UserPet, today: date) -> DailyTask | None:
    # Compatibility for tasks completed with the prototype, before automatic EXP.
    if (
        not pet.enabled or not pet.enabled_since or pet.exp >= policy.MAX_EXP
        or (pet.last_study_date and pet.last_study_date >= today)
    ):
        return None
    return db.scalar(select(DailyTask).where(
        DailyTask.user_id == pet.user_id,
        DailyTask.task_date == today,
        DailyTask.status == "completed",
        DailyTask.completed_at >= pet.enabled_since,
    ))


def state(db: Session, user_id: int, now: datetime | None = None) -> dict:
    now, today = _clock() if now is None else (_utc(now), app_day(now))
    pet = db.get(UserPet, user_id)
    result = {"day": today, "server_now": now, "pet": None}
    if pet is None:
        return result
    satiety, happiness, sleeping = _care(pet, now)
    points_balance = db.scalar(select(UserGameProfile.points_balance).where(UserGameProfile.user_id == user_id)) or 0
    level = bisect_right(policy.LEVEL_THRESHOLDS, pet.exp)
    result["pet"] = {
        "species": pet.species,
        "name": pet.name,
        "enabled": pet.enabled,
        "level": level,
        "exp": pet.exp,
        "max_exp": max(policy.MAX_EXP, pet.exp),
        "level_start_exp": policy.LEVEL_THRESHOLDS[level - 1],
        "next_level_exp": policy.LEVEL_THRESHOLDS[level] if level < policy.MAX_LEVEL else None,
        "satiety": int(satiety),
        "max_satiety": policy.MAX_STAT,
        "happiness": int(happiness),
        "max_happiness": policy.MAX_STAT,
        "mood": _mood(satiety, happiness, sleeping),
        "adopted_at": _utc(pet.adopted_at) if pet.adopted_at else None,
        "state_updated_at": _utc(pet.state_updated_at) if pet.state_updated_at else None,
        "food_price": policy.FOOD_PRICE,
        "food_satiety": policy.FOOD_SATIETY,
        "food_happiness": policy.FOOD_HAPPINESS,
        "points_balance": points_balance,
        "can_feed": pet.enabled and (pet.last_fed_date is None or pet.last_fed_date < today)
        and (satiety < policy.MAX_STAT or happiness < policy.MAX_STAT),
        "fed_today": pet.last_fed_date == today,
        "study_ready": _daily_pending(db, pet, today) is not None,
        "studied_today": pet.last_study_date == today,
        "buff_active": pet.enabled and not sleeping and _well_fed(satiety, happiness),
        "buff_satiety": policy.HAPPY_SATIETY,
        "buff_happiness": policy.HAPPY_HAPPINESS,
        "daily_exp": policy.DAILY_EXP,
        "buff_exp": policy.DAILY_EXP // policy.WELL_FED_EXP_DIVISOR,
    }
    return result


def adopt(db: Session, user_id: int, species: str, name: str | None = None) -> dict:
    if name is not None:
        name = _pet_name(name)
    now, today = _clock()
    insert = sqlite_insert if db.get_bind().dialect.name == "sqlite" else postgres_insert
    created = db.execute(insert(UserPet).values(
        user_id=user_id, species=species, name=name, enabled=True, enabled_since=now, adopted_at=now,
        satiety=policy.INITIAL_SATIETY, satiety_value=policy.INITIAL_SATIETY, satiety_date=today,
        happiness=policy.INITIAL_HAPPINESS, state_updated_at=now, last_interaction_at=now,
    ).on_conflict_do_nothing(index_elements=[UserPet.user_id])).rowcount
    pet = db.get(UserPet, user_id, populate_existing=True)
    if not created and pet.species != species:
        _error("pet_already_adopted")
    return state(db, user_id, now)


def lock_pet(db: Session, user_id: int) -> UserPet | None:
    # A write lock also serializes companion mutations on SQLite.
    db.execute(update(UserPet).where(UserPet.user_id == user_id).values(
        enabled=UserPet.enabled,
    ).execution_options(synchronize_session=False))
    return db.get(UserPet, user_id, populate_existing=True)


def _require_pet(db: Session, user_id: int) -> UserPet:
    pet = lock_pet(db, user_id)
    if pet is None:
        _error("pet_not_adopted", 404)
    return pet


def rename(db: Session, user_id: int, name: str) -> dict:
    name = _pet_name(name)
    pet = _require_pet(db, user_id)
    if not pet.enabled:
        _error("pet_paused")
    pet.name = name
    db.flush()
    return state(db, user_id)


def set_enabled(db: Session, user_id: int, enabled: bool) -> dict:
    pet = _require_pet(db, user_id)
    now, _ = _clock()
    if pet.enabled != enabled:
        satiety, happiness, _ = _care(pet, now)
        _snapshot(pet, now, satiety, happiness, interact=enabled)
        pet.enabled = enabled
        pet.enabled_since = pet.state_updated_at if enabled else None
        db.flush()
    return state(db, user_id, now)


def _check_day(pet: UserPet, day: date, today: date):
    if not pet.enabled:
        _error("pet_paused")
    if day != today:
        _error("pet_day_changed")


def meal_stats(pet: UserPet, now: datetime) -> tuple[Decimal, Decimal]:
    satiety, happiness, _ = _care(pet, now)
    if satiety >= policy.MAX_STAT and happiness >= policy.MAX_STAT:
        _error("pet_is_full")
    return satiety, happiness


def apply_meal(
    pet: UserPet, now: datetime, day: date, stats: tuple[Decimal, Decimal],
    satiety: int, happiness: int, next_study_exp: int = 0,
):
    _snapshot(pet, now, stats[0] + satiety, stats[1] + happiness, interact=True)
    pet.last_fed_date = day
    pet.satiety_date = day
    if next_study_exp:
        pet.food_exp_day = day
        pet.food_exp_bonus = min(policy.DAILY_BONUS_EXP_CAP, next_study_exp)


def feed(db: Session, user_id: int, day: date) -> dict:
    # Match the wallet -> pet lock order of learning rewards. Missing wallets have no funds.
    wallet = db.scalar(select(UserGameProfile.user_id).where(UserGameProfile.user_id == user_id).with_for_update())
    pet = _require_pet(db, user_id)
    now, today = _clock()
    _check_day(pet, day, today)
    if pet.last_fed_date and pet.last_fed_date >= today:
        return state(db, user_id, now)
    stats = meal_stats(pet, now)
    if wallet is None:
        _error("insufficient_points", 400)
    key = f"pet-food:{user_id}:{today.isoformat()}"
    if db.scalar(select(PointTransaction.id).where(PointTransaction.idempotency_key == key)) is not None:
        return state(db, user_id, now)
    award_points(db, user_id, -policy.FOOD_PRICE, "pet_food", "pet_food", today.isoformat(), key)
    apply_meal(pet, now, today, stats, policy.FOOD_SATIETY, policy.FOOD_HAPPINESS)
    db.add(PetEvent(
        user_id=user_id, source="food", source_id=today.isoformat(), app_day=today, created_at=now,
        idempotency_key=key, base_exp=0, bonus_exp=0, eligible_base_exp=0, gold_delta=-policy.FOOD_PRICE,
    ))
    db.flush()
    return state(db, user_id, now)


def record_learning(
    db: Session, user_id: int, source: str, source_id: str, day: date, occurred_at: datetime,
):
    """Record companion EXP inside the caller's wallet/learning transaction."""
    pet = lock_pet(db, user_id)
    if pet is None:
        return
    _record_learning(db, pet, source, source_id, day, _utc(occurred_at), _utc(occurred_at))


def _record_learning(
    db: Session, pet: UserPet, source: str, source_id: str, day: date, occurred_at: datetime, now: datetime,
):
    if not pet.enabled or (pet.enabled_since and occurred_at < _utc(pet.enabled_since)):
        return
    daily = source == "daily"
    if daily and pet.last_study_date and pet.last_study_date >= day:
        return
    key = f"pet-exp:{pet.user_id}:{source}:{source_id}"
    if db.scalar(select(PetEvent.id).where(PetEvent.idempotency_key == key)) is not None:
        return
    events = db.scalars(select(PetEvent).where(PetEvent.user_id == pet.user_id, PetEvent.app_day == day)).all()
    if not daily and sum(event.source == "minigame" for event in events) >= policy.MINIGAME_EXP_ROUNDS:
        return

    satiety, happiness, _ = _care(pet, now)
    if daily:
        satiety = min(policy.MAX_STAT, satiety + policy.DAILY_CARE_SATIETY)
        happiness = min(policy.MAX_STAT, happiness + policy.DAILY_CARE_HAPPINESS)
        pet.last_study_date = day
    _snapshot(pet, now, satiety, happiness, interact=True)

    available = max(0, policy.MAX_EXP - pet.exp)
    base_left = max(0, policy.DAILY_BASE_EXP_CAP - sum(event.base_exp for event in events))
    base = min(policy.DAILY_EXP if daily else policy.MINIGAME_EXP, available, base_left)
    eligible = base if _well_fed(satiety, happiness) else 0
    eligible_before = sum(event.eligible_base_exp for event in events)
    divisor = policy.WELL_FED_EXP_DIVISOR
    bonus_left = max(0, policy.DAILY_BONUS_EXP_CAP - sum(event.bonus_exp for event in events))
    well_fed_bonus = (eligible_before + eligible) // divisor - eligible_before // divisor
    equipped_bonus = base * pet_buffs.effective(db, pet).exp_percent // 100 if base else 0
    food_bonus = 0
    if base and pet.food_exp_day == day == app_day(now):
        food_bonus = pet.food_exp_bonus
        pet.food_exp_bonus = 0
    bonus = min(well_fed_bonus + equipped_bonus + food_bonus, available - base, bonus_left)

    pet.exp += base + bonus
    pet.level = bisect_right(policy.LEVEL_THRESHOLDS, pet.exp)
    db.add(PetEvent(
        user_id=pet.user_id, source=source, source_id=source_id, app_day=day, created_at=now,
        idempotency_key=key, base_exp=base, bonus_exp=bonus, eligible_base_exp=eligible, gold_delta=0,
    ))
    db.flush()


def claim_study(db: Session, user_id: int, day: date) -> dict:
    pet = _require_pet(db, user_id)
    now, today = _clock()
    _check_day(pet, day, today)
    if pet.last_study_date and pet.last_study_date >= today:
        return state(db, user_id, now)
    task = _daily_pending(db, pet, today)
    if task is None:
        _error("pet_study_unavailable")
    _record_learning(db, pet, "daily", str(task.id), today, _utc(task.completed_at), now)
    return state(db, user_id, now)
