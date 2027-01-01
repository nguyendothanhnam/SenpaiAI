from typing import Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select
from sqlalchemy.orm import Session
from starlette.concurrency import run_in_threadpool

from ..core.auth import get_current_active_user
from ..core.config import settings
from ..core.database import get_db
from ..models.database import ShiritoriAction, User
from ..services import shiritori_matches as game, shiritori_model_check as model
from ..services.ai_quota import AiPolicyError
from ..services.shiritori_lexicon import get_lexicon
from ..services.shiritori_rules import LEVELS, level_allowed

router = APIRouter(prefix="/shiritori", tags=["free-input shiritori"])
Owner = Depends(get_current_active_user)
Database = Depends(get_db)


class Action(BaseModel):
    model_config = ConfigDict(extra="forbid")
    request_id: UUID


class Start(Action):
    level: Literal["N5", "N4", "N3", "N2", "N1"]
    difficulty: Literal["easy", "normal", "hard"]
    mode: Literal["practice", "rewarded"]


class TurnNumber(Action):
    turn: int = Field(strict=True, ge=1, le=game.MAX_PLAYER_TURNS)


class WordRequest(TurnNumber):
    word: str = Field(min_length=1, max_length=100)


class Submit(WordRequest):
    choice_id: str | None = Field(default=None, max_length=80)


class Review(Action):
    word_id: str = Field(min_length=1, max_length=80)


@router.get("/catalog")
def catalog(user: User = Owner, db: Session = Database):
    bank = get_lexicon(db)
    ceiling = user.current_jlpt_level if user.current_jlpt_level in LEVELS else "N5"
    return {
        "enabled": settings.shiritori_enabled, "practice_model_check_available": model.available(),
        "turn_seconds": game.TURN_SECONDS, "hint_limit": game.HINT_LIMIT, "difficulties": list(game.THINK_MS),
        "levels": [{"level": level, "unlocked": level_allowed(level, ceiling), **bank.coverage[level]} for level in LEVELS],
    }


@router.post("/matches")
def start(body: Start, user: User = Owner, db: Session = Database):
    game.require_enabled()
    return game.start(db, user.id, body, get_lexicon(db))


@router.get("/matches/active")
def active(user: User = Owner, db: Session = Database):
    return {"match": game.active_match(db, user.id)}


@router.get("/matches/{match_id}")
def read(match_id: UUID, user: User = Owner, db: Session = Database):
    return game.get_match(db, user.id, str(match_id))


@router.post("/matches/{match_id}/turns")
def turn(match_id: UUID, body: Submit, user: User = Owner, db: Session = Database):
    game.require_enabled()
    return game.turn(db, user.id, str(match_id), body, get_lexicon(db))


@router.post("/matches/{match_id}/hint")
def hint(match_id: UUID, body: TurnNumber, user: User = Owner, db: Session = Database):
    game.require_enabled()
    return game.hint(db, user.id, str(match_id), body, get_lexicon(db))


@router.post("/matches/{match_id}/check-word")
async def check_word(match_id: UUID, body: WordRequest, user: User = Owner, db: Session = Database):
    game.require_enabled()
    key, owner = str(match_id), user.id
    bank = await run_in_threadpool(get_lexicon, db)
    ready = await run_in_threadpool(game.reserve_check, db, owner, key, body, bank)
    if ready is not None:
        return ready
    try:
        result = await model.check(body.word)
    except AiPolicyError:
        await run_in_threadpool(game.complete_check, db, owner, key, body, {"code": "model_unavailable"})
        raise
    return await run_in_threadpool(game.complete_check, db, owner, key, body, result)


@router.post("/matches/{match_id}/review")
def review(match_id: UUID, body: Review, user: User = Owner, db: Session = Database):
    return game.review(db, user.id, str(match_id), body)


@router.get("/matches/{match_id}/lookup")
def lookup(match_id: UUID, word: str = Query(min_length=1, max_length=40),
           user: User = Owner, db: Session = Database):
    match = game.get_match(db, user.id, str(match_id))
    if match["mode"] == "rewarded" and match["phase"] != "finished":
        return {"items": [], "restricted": True}
    entries = get_lexicon(db).resolve(word)
    return {"items": [entry.payload() for entry in entries[:game.MAX_CHOICES]], "restricted": False}


@router.post("/matches/{match_id}/quit")
def quit_match(match_id: UUID, body: Action, user: User = Owner, db: Session = Database):
    return game.quit_match(db, user.id, str(match_id), body)


@router.get("/review/unknown")
def unknown(user: User = Owner, db: Session = Database, limit: int = Query(30, ge=1, le=100),
            before: int | None = Query(None, ge=1)):
    statement = select(ShiritoriAction).where(
        ShiritoriAction.user_id == user.id, ShiritoriAction.kind == "turn",
        ShiritoriAction.response["code"].as_string() == "not_in_dictionary",
    )
    if before:
        statement = statement.where(ShiritoriAction.id < before)
    rows = db.scalars(statement.order_by(ShiritoriAction.id.desc()).limit(limit + 1)).all()
    return {
        "items": [{"input": row.response["input"], "suggestions": row.response["suggestions"],
                   "verified": False, "created_at": row.created_at} for row in rows[:limit]],
        "next_before": rows[limit - 1].id if len(rows) > limit else None,
    }
