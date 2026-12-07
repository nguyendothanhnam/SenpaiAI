"""Bounded minigame rewards in the same ledger/wallet as daily tasks.

The games run on the device: their counters are consistency checked, not a
server replay. Server-issued receipts, elapsed wall time, a single active round
and a daily cap limit abuse; the client never chooses a coin amount.
"""
from datetime import datetime, timedelta, timezone
from uuid import uuid4
from zoneinfo import ZoneInfo

from fastapi import HTTPException
from sqlalchemy import func

from ..core.config import settings
from ..models.database import MinigameRewardRound, User
from .rewards_service import award_points, get_or_create_profile

BASE = 5
PER_CORRECT = 2
COUNTED_CORRECT = 5
PERFECT = 5
MAX_AGE_SECONDS = 7200
MAXIMUM = BASE + PER_CORRECT * COUNTED_CORRECT + PERFECT


def now_utc():
    return datetime.now(timezone.utc)


def aware(value):
    return value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value


def lock_user(db, user_id):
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
    row = db.query(MinigameRewardRound).filter_by(user_id=user_id, client_id=body.client_id).first()
    if row:
        if row.game != body.game or row.level != body.level:
            raise HTTPException(409, 'minigame_round_conflict')
    else:
        # Starting another round closes previous receipts, without granting coins.
        for active in db.query(MinigameRewardRound).filter_by(user_id=user_id, finished_at=None).all():
            active.finished_at = now
            active.result = dict(status='superseded', coins=0, breakdown={})
        row = MinigameRewardRound(id=str(uuid4()), user_id=user_id, client_id=body.client_id,
                                  game=body.game, level=body.level, started_at=now)
        db.add(row)
        db.flush()
    return dict(id=row.id, **overview(db, user_id, now))


def finish_round(db, user_id, receipt, body, now=None):
    now = now or now_utc()
    lock_user(db, user_id)
    row = db.query(MinigameRewardRound).filter_by(user_id=user_id, id=receipt).first()
    if row is None:
        raise HTTPException(404, 'minigame_round_not_found')
    profile = get_or_create_profile(db, user_id, for_update=True)
    if row.finished_at is not None:
        # Reply with the current wallet, even after purchases or another reward.
        return dict(row.result, receipt=row.id, balance=profile.points_balance, **overview(db, user_id, now))
    elapsed = (now-aware(row.started_at)).total_seconds()
    if body.elapsed_ms > (max(0, elapsed)+2)*1000:
        raise HTTPException(422, 'minigame_invalid_duration')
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
    coins = min(total, remaining)
    if total and not coins:
        status = 'daily_cap'
    elif coins < total:
        status = 'capped'
    transaction = None
    if coins:
        transaction = award_points(db, user_id, coins, 'minigame_reward', 'minigame', row.id,
                                   f'minigame:{row.id}')
    row.finished_at = now
    row.coins = coins
    row.result = dict(status=status, coins=coins, transaction_id=transaction.id if transaction else None,
                      breakdown=dict(base=base, correct=correct, perfect=perfect, capped=total-coins),
                      correct=body.correct, mistakes=body.mistakes, reason=body.reason)
    db.flush()
    return dict(row.result, receipt=row.id, balance=profile.points_balance, **overview(db, user_id, now))
