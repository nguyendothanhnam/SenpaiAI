"""Compute and grant badges from server-owned evidence and the existing ledger."""

from datetime import datetime, timezone

from fastapi import HTTPException
from sqlalchemy import Text, cast, distinct, func, or_, select, update
from sqlalchemy.orm import Session

from ..data import badge_catalog as catalog
from ..models import database as m
from .rewards_service import award_points


def _utc_day(db, timestamp):
    if db.get_bind().dialect.name == "postgresql":
        timestamp = func.timezone("UTC", timestamp)
    return func.date(timestamp)


def _grounded_activity(db, user_id, groups):
    documents = {
        str(key): (kind, url or f"/library?doc_id={key}")
        for key, kind, url in db.execute(select(m.Document.id, m.Document.document_type, m.Document.source_url)
                                         .where(m.Document.scope == "system"))
    }
    days, used = set(), set()
    if documents:
        history = db.execute(select(m.ChatHistory.created_at, m.ChatHistory.sources).where(
            m.ChatHistory.user_id == user_id,
            m.ChatHistory.created_at.is_not(None),
            cast(m.ChatHistory.sources, Text).not_in(("[]", "null", "{}")),
        ).order_by(m.ChatHistory.created_at.desc()).execution_options(yield_per=128))
        try:
            for at, sources in history:
                if not isinstance(sources, list):
                    continue
                matches = {
                    str(source.get("id")) for source in sources
                    if isinstance(source, dict)
                    and documents.get(str(source.get("id"))) == (source.get("type"), source.get("url"))
                }
                if matches:
                    used.update(matches)
                    days.add((at.replace(tzinfo=timezone.utc) if at.tzinfo is None else at.astimezone(timezone.utc)).date())
                if ("chat" not in groups or len(days) >= catalog.TARGETS["chat"]) and (
                    "library" not in groups or len(used) >= catalog.TARGETS["library"]
                ):
                    break
        finally:
            history.close()
    return {"chat": min(len(days), catalog.TARGETS["chat"]), "library": min(len(used), catalog.TARGETS["library"])}


def progress(db: Session, user_id: int, groups=catalog.GROUPS) -> dict[str, int]:
    """Count distinct evidence without writing progress or trusting reported scores."""
    groups = set(groups)
    values = {}
    day = m.DailyTask
    item = m.DailyTaskItem
    grammar = m.GrammarPracticeAttempt
    question = m.GrammarQuestion
    writing = m.KanjiWritingAttempt
    listen = m.ListeningAttempt
    lesson = m.ListeningLesson
    flash = m.FlashcardAssessment
    receipt = m.MinigameRewardRound
    room_result = m.MinigameRoomResult
    review = m.MinigameLearningEvent
    placement = m.PlacementAttempt
    completed = (day.user_id == user_id, day.status == "completed", day.completed_at.is_not(None))
    if groups & {"daily", "streak"}:
        total, best = db.execute(select(func.count(day.id), func.max(day.streak_after)).where(*completed)).one()
        values.update(daily=total, streak=best or 0)

    verified_review = select(review.id).where(
        review.user_id == user_id, or_(review.game == receipt.game, review.game == "review"), review.action == "reviewed",
        review.source_type.in_(("kanji", "word", "kana")), review.created_at >= receipt.started_at,
        _utc_day(db, review.created_at) == _utc_day(db, receipt.finished_at),
    ).exists()
    solo_days = select(_utc_day(db, receipt.finished_at).label("day")).where(
        receipt.user_id == user_id, receipt.finished_at > receipt.started_at,
        receipt.result["status"].as_string().in_(("awarded", "capped", "daily_cap", "practice", "insufficient")),
        verified_review,
    )
    room_review = select(review.id).where(
        review.user_id == user_id, review.action == "reviewed", review.source_type.in_(("kanji", "word", "kana")),
        or_(review.game == room_result.game, review.game == "review"),
        _utc_day(db, review.created_at) == _utc_day(db, room_result.finished_at),
    ).exists()
    room_days = select(_utc_day(db, room_result.finished_at).label("day")).where(
        room_result.user_id == user_id, room_result.correct_count > 0, room_result.outcome != "left", room_review,
    )
    queries = {
        "grammar": select(func.count(distinct(grammar.question_id))).join(question, question.id == grammar.question_id).where(
            grammar.user_id == user_id, grammar.is_correct.is_(True),
            question.created_by_user_id.is_(None), question.source == "seed",
        ),
        "kanji": select(func.count(distinct(item.source_id))).join(day, day.id == item.daily_task_id).where(
            *completed, item.item_type == "kanji", item.is_correct.is_(True),
        ),
        "writing": select(func.count(distinct(writing.kanji))).where(
            writing.user_id == user_id, writing.mode == "test", writing.result["passed"].as_boolean().is_(True),
            writing.result["strictness"].as_string().in_(("standard", "strict", "very_strict")),
        ),
        "listening": select(func.count(distinct(listen.lesson_id))).join(lesson, lesson.id == listen.lesson_id).where(
            listen.user_id == user_id, listen.score >= 80, lesson.is_published.is_(True),
            lesson.created_by.is_(None), lesson.source == "seed",
        ),
        "flashcard": select(func.count(distinct(_utc_day(db, flash.created_at)))).where(
            flash.user_id == user_id, flash.mode == "test", flash.status == "completed",
            flash.result["total"].as_integer() >= 5, flash.result["accuracy"].as_integer() >= 80,
        ),
        "minigame": select(func.count()).select_from(solo_days.union(room_days).subquery()),
        "placement": select(func.count(distinct(_utc_day(db, placement.confirmed_at)))).where(
            placement.user_id == user_id, placement.status == "completed", placement.confirmed_at.is_not(None),
            placement.assessment_mode.in_(("adaptive", "confirmation")),
            placement.result["evidence_status"].as_string() == "sufficient",
            placement.result["is_demo"].as_boolean().is_(False),
        ),
    }
    for group in groups & queries.keys():
        values[group] = db.scalar(queries[group]) or 0
    if groups & {"chat", "library"}:
        values.update(_grounded_activity(db, user_id, groups))
    return {group: values[group] for group in groups}


def _locked_owner(db: Session, user_id: int):
    if db.get_bind().dialect.name == "sqlite":
        db.execute(update(m.User).where(m.User.id == user_id).values(updated_at=m.User.updated_at)
                   .execution_options(synchronize_session=False))
    return db.scalar(select(m.User.id).where(m.User.id == user_id, m.User.is_active.is_(True)).with_for_update())


def awards(db: Session, user_id: int) -> dict[tuple[str, str], m.UserBadge]:
    return {(row.badge_code, row.tier): row for row in db.scalars(select(m.UserBadge).where(m.UserBadge.user_id == user_id))}


def evaluate(db: Session, user_id: int, groups=catalog.GROUPS, *, notify=True, apply=True):
    """Recheck candidates under the owner's lock before granting in one transaction."""
    counts = progress(db, user_id, groups)
    existing = awards(db, user_id)
    candidates = [badge for badge in catalog.CATALOG if counts.get(badge.code, 0) >= badge.threshold
                  and (badge.code, badge.tier) not in existing]
    if not candidates or not apply:
        return counts, candidates
    if _locked_owner(db, user_id) is None:
        db.rollback()
        return counts, []
    existing = awards(db, user_id)
    remaining = max(0, catalog.LIFETIME_COIN_CAP - sum(row.coins_granted for row in existing.values()))
    now = datetime.now(timezone.utc)
    granted = []
    for badge in candidates:
        if (badge.code, badge.tier) in existing:
            continue
        key = f"{badge.code}:{badge.tier}"
        coins = min(remaining, badge.coins)
        if coins:
            receipt = award_points(db, user_id, coins, "learning_badge", "learning_badge", key, f"badge:{user_id}:{key}")
            coins = receipt.amount
            remaining = max(0, remaining - coins)
        db.add(m.UserBadge(
            user_id=user_id, badge_code=badge.code, tier=badge.tier, earned_at=now, coins_granted=coins,
            progress_snapshot={"count": counts[badge.code], "threshold": badge.threshold},
        ))
        if notify:
            db.add(m.Notification(
                user_id=user_id, type="badge_earned", title="Huy hiệu mới", body="Bạn vừa đạt một huy hiệu học tập.",
                url="/profile?tab=badges", data={"badge_code": badge.code, "tier": badge.tier},
                dedupe_key=f"badge:{user_id}:{key}",
            ))
        granted.append(badge)
    db.commit()
    return counts, granted


def serialize(badge: catalog.Badge, row: m.UserBadge | None, count: int = 0):
    return {
        "code": badge.code,
        "group": badge.code,
        "tier": badge.tier,
        "rarity": badge.rarity,
        "name_key": badge.name_key,
        "description_key": badge.description_key,
        "icon": badge.icon,
        "threshold": badge.threshold,
        "progress": min(badge.threshold, max(count, row.progress_snapshot["count"] if row else 0)),
        "hidden": badge.hidden,
        "reward_coins": badge.coins,
        "coins_granted": row.coins_granted if row else 0,
        "earned_at": _utc(row.earned_at) if row else None,
        "seen_at": _utc(row.seen_at) if row else None,
        "pin_slot": row.pin_slot if row else None,
    }


def _utc(value):
    if value is not None and value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value


def set_pin(db: Session, user_id: int, code: str, tier: str, pinned: bool):
    if _locked_owner(db, user_id) is None:
        raise HTTPException(404, "badge_not_found")
    owned = awards(db, user_id)
    row = owned.get((code, tier))
    badge = catalog.BY_KEY.get((code, tier))
    if row is None or badge is None:
        raise HTTPException(404, "badge_not_found")
    if pinned and row.pin_slot is None:
        occupied = {earned.pin_slot for earned in owned.values()}
        slot = next((i for i in range(1, catalog.PIN_LIMIT + 1) if i not in occupied), None)
        if slot is None:
            raise HTTPException(409, "badge_pin_limit")
        row.pin_slot = slot
    elif not pinned:
        row.pin_slot = None
    response = serialize(badge, row)
    db.commit()
    return response
