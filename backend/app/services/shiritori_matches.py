"""Authoritative match state, clocks, review records and receipt settlement."""

import hashlib
import json
from copy import deepcopy
from datetime import datetime, timedelta, timezone
from random import SystemRandom
from uuid import uuid4

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import NoResultFound

from ..core.config import settings
from ..models.database import MinigameLearningEvent, ShiritoriAction, ShiritoriMatch, User
from . import minigame_rewards as rewards, shiritori_model_check as model
from .shiritori_lexicon import word_identity
from .shiritori_rules import LEVELS, clock_state, first_kana, input_token, last_kana, level_allowed, link_error, utc

TURN_SECONDS = 25
MAX_PLAYER_TURNS = 30
HINT_LIMIT = 3
MAX_CHOICES = 16
START_HOURLY = 12
ACTIONS_PER_MINUTE = 30
CHECKS_HOURLY = 6
THINK_MS = {"easy": 450, "normal": 700, "hard": 950}
random = SystemRandom()


def now_utc():
    return datetime.now(timezone.utc)


def require_enabled():
    if not settings.shiritori_enabled:
        raise HTTPException(503, "shiritori_disabled")


def lock_owner(db, owner):
    try:
        rewards.lock_user(db, owner)
    except NoResultFound as error:
        raise HTTPException(404, "shiritori_match_not_found") from error


def _owned(db, owner, match_id):
    row = db.scalar(select(ShiritoriMatch).where(
        ShiritoriMatch.id == match_id, ShiritoriMatch.user_id == owner
    ).execution_options(populate_existing=True))
    if row is None:
        raise HTTPException(404, "shiritori_match_not_found")
    return row


def _rate_limited(seconds):
    raise HTTPException(429, "shiritori_rate_limited", headers={"Retry-After": str(seconds)})


def _word_move(word, actor, played, visible=None):
    return {**word, "actor": actor, "played_at": played.isoformat(), "visible_at": (visible or played).isoformat()}


def _used_words(state):
    return {key for move in state["moves"] for key in (move["reading"], word_identity(move["id"]))}


def view(match, now):
    state = match.state
    visible = [move for move in state["moves"] if datetime.fromisoformat(move["visible_at"]) <= now]
    thinking = len(visible) != len(state["moves"]) or match.finished_at is None and utc(match.opens_at) > now
    finished = match.finished_at is not None and not thinking
    return {
        "id": match.id, "level": match.level, "difficulty": match.difficulty, "mode": match.mode,
        "phase": "thinking" if thinking else "finished" if finished else "player",
        "server_time": now.isoformat(), "opens_at": utc(match.opens_at).isoformat(),
        "deadline_at": utc(match.deadline_at).isoformat(),
        "turn": state["turn"], "required_kana": visible[-1]["last"] if visible and not thinking and not finished else None,
        "moves": visible, "longest_chain": sum(move["last"] != "ん" for move in visible),
        "hints_remaining": HINT_LIMIT - state["hints_used"], "model_check_available": match.mode == "practice" and model.available(),
        "last_issue": state.get("last_issue"), "outcome": state.get("outcome") if finished else None,
        "reward": state.get("reward") if finished else None,
    }


def _finish(db, match, state, outcome, now):
    state["outcome"] = outcome
    state["last_issue"] = None
    match.active_slot, match.finished_at = None, now
    if match.mode == "rewarded" and outcome in ("player_ends_n", "ai_ends_n", "ai_no_word", "turn_limit"):
        state["reward"] = rewards.settle_server_shiritori(db, match, now, state["unassisted_turns"], outcome)
    match.state = state


def _expire(db, match, now):
    if match.finished_at is None and clock_state(now, match.opens_at, match.deadline_at) == "timeout":
        _finish(db, match, deepcopy(match.state), "timeout", now)
        return True
    return False


def get_match(db, owner, match_id):
    match = _owned(db, owner, match_id)
    now = now_utc()
    if match.finished_at is None and now >= utc(match.deadline_at):
        lock_owner(db, owner)
        match = _owned(db, owner, match_id)
        now = now_utc()
        _expire(db, match, now)
        result = view(match, now)
        db.commit()
        return result
    return view(match, now)


def active_match(db, owner):
    key = db.scalar(select(ShiritoriMatch.id).where(ShiritoriMatch.user_id == owner, ShiritoriMatch.active_slot == 1))
    return get_match(db, owner, key) if key else None


def start(db, owner, body, bank):
    require_enabled()
    lock_owner(db, owner)
    now = now_utc()
    request_key = str(body.request_id)
    old = db.scalar(select(ShiritoriMatch).where(
        ShiritoriMatch.user_id == owner, ShiritoriMatch.start_key == request_key
    ))
    if old is not None:
        if (old.level, old.difficulty, old.mode) != (body.level, body.difficulty, body.mode):
            raise HTTPException(409, "shiritori_request_conflict")
        _expire(db, old, now)
        payload = view(old, now)
        db.commit()
        return payload
    level = db.scalar(select(User.current_jlpt_level).where(User.id == owner))
    if not level_allowed(body.level, level if level in LEVELS else "N5"):
        raise HTTPException(422, "shiritori_level_locked")
    remaining = bank.openers[body.level]
    if not remaining:
        raise HTTPException(422, "shiritori_dictionary_insufficient")
    running = db.scalar(select(ShiritoriMatch).where(ShiritoriMatch.user_id == owner, ShiritoriMatch.active_slot == 1))
    if running is not None and not _expire(db, running, now):
        raise HTTPException(409, {"code": "shiritori_match_active", "match_id": running.id})
    starts = db.scalar(select(func.count(ShiritoriMatch.id)).where(
        ShiritoriMatch.user_id == owner, ShiritoriMatch.created_at > now - timedelta(hours=1)
    ))
    if starts >= START_HOURLY:
        _rate_limited(3600)
    db.flush()
    first = random.choice(remaining)
    match = ShiritoriMatch(
        id=str(uuid4()), user_id=owner, start_key=request_key, level=body.level, difficulty=body.difficulty,
        mode=body.mode, active_slot=1, created_at=now, opens_at=now, deadline_at=now + timedelta(seconds=TURN_SECONDS),
        state={"moves": [_word_move(first.payload(), "ai", now)], "turn": 1, "hints_used": 0,
               "assisted": False, "valid_turns": 0, "unassisted_turns": 0},
    )
    db.add(match)
    payload = view(match, now)
    db.commit()
    return payload


def _fingerprint(kind, body):
    canonical = json.dumps([kind, body.model_dump(mode="json", exclude={"request_id"})], sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(canonical.encode("utf-8")).hexdigest()


def _prepare(db, owner, match_id, body, kind):
    lock_owner(db, owner)
    now = now_utc()
    match = _owned(db, owner, match_id)
    previous = db.scalar(select(ShiritoriAction).where(
        ShiritoriAction.match_id == match.id, ShiritoriAction.request_key == str(body.request_id)
    ))
    fingerprint = _fingerprint(kind, body)
    if previous is not None:
        if previous.fingerprint != fingerprint:
            raise HTTPException(409, "shiritori_request_conflict")
        _expire(db, match, now)
        return match, previous, now, True
    _expire(db, match, now)
    total = db.scalar(select(func.count(ShiritoriAction.id)).where(
        ShiritoriAction.user_id == owner, ShiritoriAction.created_at > now - timedelta(minutes=1)
    ))
    if total >= ACTIONS_PER_MINUTE:
        _rate_limited(60)
    action = ShiritoriAction(user_id=owner, match_id=match.id, request_key=str(body.request_id),
                            fingerprint=fingerprint, kind=kind, created_at=now)
    return match, action, now, False


def _submit_result(db, match, action, now, outcome, replay=False):
    if not replay:
        action.response = outcome
        db.add(action)
    result = {"action": outcome, "match": view(match, now), "replayed": replay}
    db.commit()
    return result


def _gate(match, body, now):
    if match.finished_at is not None:
        return "turn_timeout" if match.state["outcome"] == "timeout" else "match_finished"
    if body.turn != match.state["turn"]:
        return "turn_mismatch"
    if clock_state(now, match.opens_at, match.deadline_at) == "thinking":
        return "ai_thinking"
    return None


def _record_review(db, match, word):
    if not word.get("verified"):
        return
    key = f"shiritori:{match.id}:{word['id']}"
    existing = db.scalar(select(MinigameLearningEvent.id).where(
        MinigameLearningEvent.user_id == match.user_id, MinigameLearningEvent.event_key == key
    ))
    if existing is None:
        db.add(MinigameLearningEvent(
            user_id=match.user_id, event_key=key, game=rewards.SERVER_SHIRITORI, source_type="word",
            source_id=word["id"], action="wrong", answer="", jlpt_level=word["level"],
        ))


def _model_candidate(db, match, body):
    if match.mode != "practice" or not body.choice_id or not body.choice_id.startswith("model:"):
        return None
    request_key = body.choice_id.removeprefix("model:")
    row = db.scalar(select(ShiritoriAction).where(
        ShiritoriAction.match_id == match.id, ShiritoriAction.request_key == request_key, ShiritoriAction.kind == "check",
    ))
    if row is not None and row.response["code"] == "model_unverified" and row.response["turn"] == body.turn:
        token = input_token(body.word)
        if token and row.response.get("token") == list(token):
            return row.response["word"]
    return None


def _resolve(db, match, body, bank):
    if not input_token(body.word):
        return None, {"code": "invalid_input"}
    matches = bank.resolve(body.word)
    if body.choice_id:
        selected = next((entry.payload() for entry in matches if entry.id == body.choice_id), None)
        if selected is None and not matches:
            selected = _model_candidate(db, match, body)
        return selected, None if selected else {"code": "invalid_choice"}
    if not matches:
        return None, {"code": "not_in_dictionary"}
    if len(matches) > 1:
        ordered = sorted(matches, key=lambda word: not level_allowed(word.level, match.level))
        return None, {"code": "ambiguous_word", "choices": [word.payload() for word in ordered[:MAX_CHOICES]],
                      "has_more": len(ordered) > MAX_CHOICES}
    return matches[0].payload(), None


def turn(db, owner, match_id, body, bank):
    match, action, now, replay = _prepare(db, owner, match_id, body, "turn")
    if replay:
        return _submit_result(db, match, action, now, action.response, True)
    gate = _gate(match, body, now)
    if gate:
        return _submit_result(db, match, action, now, {"code": gate, "accepted": False})
    state = deepcopy(match.state)
    required = state["moves"][-1]["last"]
    used = _used_words(state)
    word, issue = _resolve(db, match, body, bank)
    if word:
        error = link_error(word["reading"], word["level"], match.level, required, used)
        if word_identity(word["id"]) in used:
            error = "already_used"
        if error and error != "ends_n":
            issue = {"code": error, "word": word}
            _record_review(db, match, word)
    if issue:
        if issue["code"] == "not_in_dictionary":
            issue["input"] = body.word
            suggestions = []
            if not state["assisted"] and state["hints_used"] < HINT_LIMIT:
                suggestions = bank.continuations(match.level, required, used, safe=True)[:1]
            issue["suggestions"] = [item.payload() for item in suggestions]
            if suggestions:
                state["assisted"] = True
                state["hints_used"] += 1
                _record_review(db, match, suggestions[0].payload())
        state["last_issue"] = {**issue, "input": body.word}
        match.state = state
        return _submit_result(db, match, action, now, {**issue, "accepted": False})
    state["last_issue"] = None
    state["moves"].append(_word_move(word, "player", now))
    if word["last"] == "ん":
        _record_review(db, match, word)
        _finish(db, match, state, "player_ends_n", now)
        return _submit_result(db, match, action, now, {"code": "ends_n", "accepted": True})
    state["valid_turns"] += 1
    if not state["assisted"] and word["verified"]:
        state["unassisted_turns"] += 1
    if state["valid_turns"] >= MAX_PLAYER_TURNS:
        _finish(db, match, state, "turn_limit", now)
    else:
        reply = bank.choose(match.level, word["last"], used | {word["reading"], word_identity(word["id"])}, match.difficulty, random)
        if reply is None:
            _finish(db, match, state, "ai_no_word", now)
        else:
            ready = now + timedelta(milliseconds=THINK_MS[match.difficulty])
            state["moves"].append(_word_move(reply.payload(), "ai", now, ready))
            if reply.last == "ん":
                match.opens_at = ready
                _finish(db, match, state, "ai_ends_n", now)
            else:
                state["turn"] += 1
                state["assisted"] = False
                match.opens_at = ready
                match.deadline_at = ready + timedelta(seconds=TURN_SECONDS)
                match.state = state
    return _submit_result(db, match, action, now, {"code": "accepted", "accepted": True})


def hint(db, owner, match_id, body, bank):
    match, action, now, replay = _prepare(db, owner, match_id, body, "hint")
    if replay:
        return _submit_result(db, match, action, now, action.response, True)
    gate = _gate(match, body, now)
    if gate:
        return _submit_result(db, match, action, now, {"code": gate})
    state = deepcopy(match.state)
    if state["hints_used"] >= HINT_LIMIT:
        return _submit_result(db, match, action, now, {"code": "hint_limit"})
    used = _used_words(state)
    choices = bank.continuations(match.level, state["moves"][-1]["last"], used, safe=True)
    if not choices:
        return _submit_result(db, match, action, now, {"code": "no_hint"})
    word = random.choice(choices).payload()
    state["hints_used"] += 1
    state["assisted"] = True
    match.state = state
    _record_review(db, match, word)
    return _submit_result(db, match, action, now, {"code": "hint", "word": word})


def review(db, owner, match_id, body):
    match, action, now, replay = _prepare(db, owner, match_id, body, "review")
    if replay:
        return _submit_result(db, match, action, now, action.response, True)
    word = next((move for move in view(match, now)["moves"] if move["id"] == body.word_id and move["verified"]), None)
    if word is None:
        raise HTTPException(404, "shiritori_review_word_not_found")
    _record_review(db, match, word)
    return _submit_result(db, match, action, now, {"code": "review_saved", "word_id": word["id"]})


def quit_match(db, owner, match_id, body):
    match, action, now, replay = _prepare(db, owner, match_id, body, "quit")
    if replay:
        return _submit_result(db, match, action, now, action.response, True)
    if match.finished_at is None:
        _finish(db, match, deepcopy(match.state), "quit", now)
    return _submit_result(db, match, action, now, {"code": match.state["outcome"]})


def reserve_check(db, owner, match_id, body, bank):
    match, action, now, replay = _prepare(db, owner, match_id, body, "check")
    if replay:
        response = action.response
        if response["code"] == "model_pending" and now >= utc(action.created_at) + timedelta(seconds=model.TIMEOUT + 2):
            response = {"code": _gate(match, body, now) or "model_unavailable"}
            action.response = response
        return _submit_result(db, match, action, now, response, True)
    if match.mode != "practice":
        raise HTTPException(403, "shiritori_model_practice_only")
    gate = _gate(match, body, now)
    if gate:
        return _submit_result(db, match, action, now, {"code": gate})
    token = input_token(body.word)
    if not token:
        return _submit_result(db, match, action, now, {"code": "invalid_input"})
    if bank.resolve(body.word):
        return _submit_result(db, match, action, now, {"code": "dictionary_word"})
    if not settings.shiritori_practice_ai_enabled:
        return _submit_result(db, match, action, now, {"code": "model_disabled"})
    recent = db.scalar(select(func.count(ShiritoriAction.id)).where(
        ShiritoriAction.user_id == owner, ShiritoriAction.kind == "check",
        ShiritoriAction.created_at > now - timedelta(hours=1),
    ))
    if recent >= CHECKS_HOURLY:
        _rate_limited(3600)
    action.response = {"code": "model_pending", "turn": body.turn, "token": list(token)}
    db.add(action)
    db.commit()
    return None


def complete_check(db, owner, match_id, body, result):
    lock_owner(db, owner)
    match = _owned(db, owner, match_id)
    now = now_utc()
    _expire(db, match, now)
    action = db.scalar(select(ShiritoriAction).where(
        ShiritoriAction.match_id == match_id, ShiritoriAction.request_key == str(body.request_id)
    ))
    if action.response["code"] != "model_pending":
        return _submit_result(db, match, action, now, action.response, True)
    gate = _gate(match, body, now)
    response = {"code": gate or result["code"]}
    if not gate and result["code"] == "model_unverified":
        reading = result["reading"]
        if not last_kana(reading):
            response["code"] = "model_uncertain"
        else:
            response.update(turn=body.turn, token=action.response["token"], word={
                "id": f"model:{body.request_id}", "word": body.word, "reading": reading,
                "level": None, "meaning_vi": result["meaning_vi"], "meaning_en": None,
                "first": first_kana(reading), "last": last_kana(reading), "verified": False,
            })
    return _submit_result(db, match, action, now, response)
