"""Bounded minigame rewards in the same ledger/wallet as daily tasks.

The games run on the device: their counters are consistency checked, not a
server replay. Server-issued receipts, elapsed wall time, a single active round
and a daily cap limit abuse; the client never chooses a coin amount.
"""
from datetime import datetime, timedelta, timezone
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import func, update

from ..core.config import settings
from ..core import pet_shop_config
from ..models.database import MinigameRewardRound, User
from . import pet_buffs, pet_service
from .rewards_service import award_points, get_or_create_profile

BASE = 5
PER_CORRECT = 2
COUNTED_CORRECT = 5
PERFECT = 5
MAX_AGE_SECONDS = 7200
MAXIMUM = BASE + PER_CORRECT * COUNTED_CORRECT + PERFECT
SERVER_SHIRITORI = "shiritori_free"


def now_utc():
    return datetime.now(timezone.utc)


def aware(value):
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value


def lock_user(db, user_id):
    if db.get_bind().dialect.name == 'sqlite':
        db.execute(update(User).where(User.id == user_id).values(is_active=User.is_active, updated_at=User.updated_at)
                   .execution_options(synchronize_session=False))
    db.query(User.id).filter_by(id=user_id).with_for_update().one()


def policy():
    return dict(base=BASE, per_correct=PER_CORRECT, counted_correct=COUNTED_CORRECT,
                perfect=PERFECT, maximum=MAXIMUM,
                daily_cap=settings.minigame_daily_coin_cap)


def day_window(now):
    local = now.astimezone(ZoneInfo(settings.app_timezone))
    start = local.replace(hour=0, minute=0, second=0, microsecond=0)
    return local.date().isoformat(), start.astimezone(timezone.utc), (start + timedelta(days=1)).astimezone(timezone.utc)


def daily_earned(db, user_id, now):
    _, start, end = day_window(now)
    return int(db.query(func.coalesce(func.sum(MinigameRewardRound.coins), 0)).filter(
        MinigameRewardRound.user_id == user_id,
        MinigameRewardRound.finished_at >= start, MinigameRewardRound.finished_at < end).scalar())


def overview(db, user_id, now=None):
    now = now or now_utc()
    earned = daily_earned(db, user_id, now)
    return dict(policy=policy(), earned_today=earned,
                remaining_today=max(0, settings.minigame_daily_coin_cap-earned), day=day_window(now)[0],
                timezone=settings.app_timezone)


def settle_server_shiritori(db, match, now, valid_turns, outcome):
    """Record a completed server-scored match while its owner's lock is held."""
    remaining = max(0, settings.minigame_daily_coin_cap - daily_earned(db, match.user_id, now))
    bonus = {"easy": 0, "normal": 1, "hard": 2}[match.difficulty]
    eligible = min(MAXIMUM, BASE + PER_CORRECT * min(valid_turns, COUNTED_CORRECT) + bonus) if valid_turns >= 3 else 0
    coins = min(remaining, eligible)
    status = "insufficient" if not eligible else "daily_cap" if not coins else "capped" if coins < eligible else "awarded"
    transaction = award_points(db, match.user_id, coins, "minigame_reward", "minigame", match.id,
                               f"minigame:{match.id}") if coins else None
    result = {"status": status, "coins": coins, "outcome": outcome, "valid_turns": valid_turns,
              "transaction_id": transaction.id if transaction else None}
    db.add(MinigameRewardRound(
        id=match.id, user_id=match.user_id, client_id=f"server-shiritori:{match.id}", game=SERVER_SHIRITORI,
        level=match.level, started_at=match.created_at, finished_at=now, coins=coins, result=result,
    ))
    return {"receipt": match.id, **result}


def _new_round_context(db, user_id, row, body, now):
    if not (body.use_pet_buffs or body.mode):
        return None
    pet = pet_service.lock_pet(db, user_id) if body.use_pet_buffs else None
    buffs = pet_buffs.effective(db, pet)
    context = dict(mode=body.mode, use_pet_buffs=body.use_pet_buffs)
    if body.mode == 'timed_practice':
        seconds = buffs.seconds if buffs.seconds and pet_buffs.consume_round_buff(
            db, pet, buffs.timer_id, 'timer', row.id, pet_service.app_day(now), now,
        ) else 0
        context.update(
            duration_bonus_seconds=seconds,
            deadline_at=(now + timedelta(seconds=pet_shop_config.TIMED_PRACTICE_SECONDS + seconds)).isoformat(),
        )
    else:
        # The single unfinished receipt is the charm reservation. Consuming it
        # is deferred until a positive bonus can actually be awarded.
        context.update(charm_id=buffs.charm_id, gold_bonus=buffs.gold)
    return context


def _public_context(row):
    context = row.pet_context
    if not context:
        return {}
    if context["mode"] == 'timed_practice':
        return dict(client_id=row.client_id, mode=context['mode'], deadline_at=context['deadline_at'],
                    duration_bonus_seconds=context['duration_bonus_seconds'])
    return dict(client_id=row.client_id, pet_gold_bonus_max=context['gold_bonus'])


def start_round(db, user_id, body, now=None):
    now = now or now_utc()
    if body.user_id != user_id:
        raise HTTPException(403, 'minigame_account_changed')
    lock_user(db, user_id)
    levels = ('N5', 'N4', 'N3', 'N2', 'N1')
    learner_level = db.query(User.current_jlpt_level).filter_by(id=user_id).scalar()
    maximum_level = levels.index(learner_level) if learner_level in levels else 0
    if levels.index(body.level) > maximum_level:
        raise HTTPException(422, 'minigame_level_not_allowed')
    if body.mode and body.game not in pet_shop_config.TIMED_PRACTICE_GAMES:
        raise HTTPException(422, 'minigame_timed_practice_unavailable')
    row = db.query(MinigameRewardRound).filter_by(user_id=user_id, client_id=body.client_id).first()
    if row:
        context = row.pet_context or {}
        if (row.game != body.game or row.level != body.level or context.get('mode') != body.mode
                or context.get('use_pet_buffs', False) != body.use_pet_buffs):
            raise HTTPException(409, 'minigame_round_conflict')
    else:
        # Starting another round closes previous receipts, without granting coins.
        for active in db.query(MinigameRewardRound).filter_by(user_id=user_id, finished_at=None).all():
            active.finished_at = now
            active.result = dict(status='superseded', coins=0, breakdown={})
        row = MinigameRewardRound(id=str(uuid4()), user_id=user_id, client_id=body.client_id,
                                  game=body.game, level=body.level, started_at=now)
        row.pet_context = _new_round_context(db, user_id, row, body, now)
        db.add(row)
        db.flush()
    return dict(id=row.id, **_public_context(row), **overview(db, user_id, now))


def _apply_gold_buff(db, row, total, remaining, now):
    context = row.pet_context or {}
    offered = min(context.get('gold_bonus', 0), pet_shop_config.MAX_MINIGAME_GOLD)
    bonus = min(total + offered, MAXIMUM, remaining) - min(total, remaining)
    if bonus <= 0 or total == 0:
        return 0
    pet = pet_service.lock_pet(db, row.user_id)
    if pet and pet.enabled_since and aware(pet.enabled_since) > aware(row.started_at):
        return 0
    if pet_buffs.consume_round_buff(
        db, pet, context.get('charm_id'), 'charm', row.id, pet_service.app_day(now), now,
    ):
        return bonus
    return 0


def finish_round(db, user_id, receipt, body, now=None):
    now = now or now_utc()
    lock_user(db, user_id)
    row = db.query(MinigameRewardRound).filter_by(user_id=user_id, id=receipt).first()
    if row is None or row.game == SERVER_SHIRITORI:
        raise HTTPException(404, 'minigame_round_not_found')
    if (row.pet_context or body.client_id is not None) and body.client_id != row.client_id:
        raise HTTPException(409, 'minigame_round_conflict')
    profile = get_or_create_profile(db, user_id, for_update=True)
    if row.finished_at is not None:
        # Reply with the current wallet, even after purchases or another reward.
        return dict(row.result, receipt=row.id, balance=profile.points_balance, **_public_context(row), **overview(db, user_id, now))
    elapsed = (now-aware(row.started_at)).total_seconds()
    if body.elapsed_ms > (max(0, elapsed)+2)*1000:
        raise HTTPException(422, 'minigame_invalid_duration')
    if (row.pet_context or {}).get('mode') == 'timed_practice':
        # This dedicated mode has a server deadline and no assessed outcome or payout.
        deadline = datetime.fromisoformat(row.pet_context['deadline_at'])
        status = 'expired' if now > deadline else 'quit' if body.reason == 'quit' else 'practice'
        row.finished_at = now
        row.result = dict(status=status, coins=0, transaction_id=None, breakdown={})
        db.flush()
        return dict(row.result, receipt=row.id, balance=profile.points_balance, **_public_context(row), **overview(db, user_id, now))
    status = 'awarded'
    if elapsed > MAX_AGE_SECONDS:
        status = 'expired'
    elif body.reason == 'quit':
        status = 'quit'
    elif body.correct == 0:
        status = 'insufficient'
    base = BASE if status == 'awarded' else 0
    correct = PER_CORRECT * min(body.correct, COUNTED_CORRECT) if base else 0
    perfect = PERFECT if base and body.correct >= COUNTED_CORRECT and body.mistakes == 0 else 0
    total = base+correct+perfect
    remaining = max(0, settings.minigame_daily_coin_cap-daily_earned(db, user_id, now))
    normal = min(total, remaining)
    bonus = _apply_gold_buff(db, row, total, remaining, now)
    coins = normal + bonus
    if total and not normal:
        status = 'daily_cap'
    elif normal < total:
        status = 'capped'
    transaction = None
    if coins:
        transaction = award_points(db, user_id, coins, 'minigame_reward', 'minigame', row.id,
                                   f'minigame:{row.id}')
    row.finished_at = now
    row.coins = coins
    row.result = dict(status=status, coins=coins, transaction_id=transaction.id if transaction else None,
                      breakdown=dict(base=base, correct=correct, perfect=perfect, capped=total-normal),
                      correct=body.correct, mistakes=body.mistakes, reason=body.reason)
    if (row.pet_context or {}).get('use_pet_buffs'):
        row.result['pet_gold_bonus'] = bonus
    if total:
        pet_service.record_learning(db, user_id, "minigame", row.id, pet_service.app_day(now), now)
    db.flush()
    return dict(row.result, receipt=row.id, balance=profile.points_balance, **_public_context(row), **overview(db, user_id, now))
