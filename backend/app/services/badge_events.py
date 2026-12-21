"""Queue badge checks only after the main transaction has committed."""

import asyncio
import logging
from collections import OrderedDict
from threading import Lock

from sqlalchemy import event

from ..core.database import SessionLocal
from ..models import database as m
from .badges import evaluate

logger = logging.getLogger(__name__)
MAX_PENDING = 512
_pending: OrderedDict[int, set[str]] = OrderedDict()
_lock = Lock()
_session_key = "learning_badge_candidates"

_SOURCES = {
    m.DailyTask: (("daily", "streak", "kanji"), lambda row: row.status == "completed"),
    m.GrammarPracticeAttempt: (("grammar",), lambda row: row.is_correct),
    m.KanjiWritingAttempt: (("writing",), lambda row: row.mode == "test"),
    m.ListeningAttempt: (("listening",), lambda row: row.score >= 80),
    m.FlashcardAssessment: (("flashcard",), lambda row: row.status == "completed"),
    m.MinigameRewardRound: (("minigame",), lambda row: row.finished_at is not None),
    m.MinigameRoomResult: (("minigame",), lambda row: row.correct_count > 0 and row.outcome != "left"),
    m.MinigameLearningEvent: (("minigame",), lambda row: row.action == "reviewed"),
    m.PlacementAttempt: (("placement",), lambda row: row.confirmed_at is not None),
    m.ChatHistory: (("chat", "library"), lambda row: bool(row.sources)),
}


def _collect(session, _context, _instances):
    try:
        for row in session.new.union(session.dirty):
            source = _SOURCES.get(type(row))
            if source and source[1](row) and row.user_id is not None:
                session.info.setdefault(_session_key, {}).setdefault(row.user_id, set()).update(source[0])
    except Exception:
        logger.exception("Could not schedule learning badge checks")


def _publish(session):
    if session.in_nested_transaction():
        return
    try:
        with _lock:
            for user_id, groups in session.info.pop(_session_key, {}).items():
                if user_id in _pending or len(_pending) < MAX_PENDING:
                    _pending.setdefault(user_id, set()).update(groups)
    except Exception:
        logger.exception("Could not publish learning badge checks")


def _discard(session):
    if not session.in_nested_transaction():
        session.info.pop(_session_key, None)


def install(session_factory):
    for name, listener in (("before_flush", _collect), ("after_commit", _publish), ("after_rollback", _discard)):
        if not event.contains(session_factory, name, listener):
            event.listen(session_factory, name, listener)


def process_one(session_factory=SessionLocal):
    with _lock:
        if not _pending:
            return False
        user_id, groups = _pending.popitem(last=False)
    try:
        with session_factory() as db:
            evaluate(db, user_id, groups)
    except Exception:
        logger.exception("Learning badge check failed; it can be reconciled on demand")
    return True


async def run_worker():
    while True:
        worked = await asyncio.to_thread(process_one)
        if not worked:
            await asyncio.sleep(1)
