"""Authoritative timed reading rounds. Reads never advance or mutate a match."""

from datetime import datetime, timedelta, timezone
from functools import lru_cache
from secrets import SystemRandom, choice

from fastapi import HTTPException
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import IntegrityError

from ..models.database import MinigameRoom as Room, MinigameRoomAction as Action, MinigameRoomPlayer as Player, User
from .minigame_learning import words

ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
CODE_PATTERN = f"^[{ALPHABET}]{{8}}$"
MAX_PLAYERS = 8
ROUNDS = 5
LOBBY_TIME = timedelta(minutes=30)
COUNTDOWN = timedelta(seconds=3)
ANSWER_TIME = timedelta(seconds=15)
ROUND_TIME = ANSWER_TIME + timedelta(seconds=4)
MAX_ACTIONS = 24
RATE_WINDOW = timedelta(seconds=10)
random = SystemRandom()


def now_utc():
    return datetime.now(timezone.utc)


def aware(value):
    return value if value.tzinfo else value.replace(tzinfo=timezone.utc)


@lru_cache(maxsize=1)
def reading_bank():
    prompts = {}
    for row in words().values():
        if row["level"] == "N5" and row["word"] != row["reading"]:
            prompts.setdefault(row["word"], set()).add(row["reading"])
    unambiguous = [(word, next(iter(readings))) for word, readings in prompts.items() if len(readings) == 1]
    return unambiguous, sorted({reading for _, reading in unambiguous})


def make_questions():
    bank, readings = reading_bank()
    if len(bank) < ROUNDS or len(readings) < 4:
        raise HTTPException(503, detail="unavailable")
    questions = []
    for word, answer in random.sample(bank, ROUNDS):
        options = random.sample([reading for reading in readings if reading != answer], 3) + [answer]
        random.shuffle(options)
        questions.append({"prompt": word, "options": options, "correct": options.index(answer)})
    return questions


def room_players(db, code):
    return db.scalars(select(Player).where(Player.room_code == code).order_by(Player.id)).all()


def clock(room, now):
    if room.starts_at is None:
        expiry = aware(room.created_at) + LOBBY_TIME
        return ("lobby", None, expiry) if now < expiry else ("expired", None, None)
    start = aware(room.starts_at)
    if now < start:
        return "countdown", None, start
    index = (now - start) // ROUND_TIME
    if index >= len(room.questions):
        return "finished", None, None
    opened = start + index * ROUND_TIME
    if now < opened + ANSWER_TIME:
        return "question", index, opened + ANSWER_TIME
    return "reveal", index, opened + ROUND_TIME


def timestamp(value):
    return int(value.timestamp() * 1000) if value is not None else None


def snapshot(db, user_id, code):
    # Resolve membership and its room from one read so concurrent leave/delete cannot mix versions.
    now = now_utc()
    visible = db.execute(select(Room, Player).join(Player, Player.room_code == Room.code)
                         .where(Room.code == code).order_by(Player.id)).all()
    owner = next((player for _, player in visible if player.user_id == user_id and player.left_at is None), None)
    if owner is None:
        raise HTTPException(404, detail="room_missing")
    room = visible[0][0]
    phase, index, deadline = clock(room, now)
    if phase == "finished":
        ended = len(room.questions)
    else:
        ended = (index or 0) + (phase == "reveal")
    players = []
    for _, player in visible:
        score = 100 * sum(player.answers.get(str(i), {}).get("option") == room.questions[i]["correct"] for i in range(ended))
        players.append({"seat": player.seat, "you": player.id == owner.id, "score": score, "left": player.left_at is not None})
    question = None
    if index is not None:
        source = room.questions[index]
        question = {"number": index + 1, "prompt": source["prompt"], "options": source["options"],
                    "selection": owner.answers.get(str(index), {}).get("option")}
        if phase == "reveal":
            question["correct"] = source["correct"]
    host = visible[0][1].seat
    return {"code": code, "phase": phase, "server_time_ms": timestamp(now), "deadline_ms": timestamp(deadline),
            "rounds": ROUNDS, "host": host, "players": players, "question": question}


def lock_room(db, code):
    return db.scalar(select(Room).where(Room.code == code).with_for_update())


def create_room(db, user_id, now):
    for _ in range(5):
        code = "".join(choice(ALPHABET) for _ in range(8))
        try:
            with db.begin_nested():
                db.add(Room(code=code, created_at=now, questions=[]))
                db.flush()
        except IntegrityError:
            if db.get(Room, code) is None:
                raise
            continue
        db.add(Player(room_code=code, user_id=user_id, seat=1, joined_at=now, answers={}))
        return code
    raise HTTPException(503, detail="unavailable")


def require(condition, status, detail):
    if not condition:
        raise HTTPException(status, detail=detail)


def change_room(db, user_id, command):
    code = command.get("code")
    kind = command["kind"]
    if kind == "create":
        return create_room(db, user_id, now_utc())
    room = lock_room(db, code)
    require(room is not None, 404, "room_missing")
    now = now_utc()
    players = room_players(db, code)
    player = next((row for row in players if row.user_id == user_id and row.left_at is None), None)
    phase, index, _ = clock(room, now)
    if kind == "join":
        require(phase != "expired", 409, "room_expired")
        if player is None:
            require(phase == "lobby", 409, "room_started")
            require(len(players) < MAX_PLAYERS, 409, "room_full")
            taken = {row.seat for row in players}
            seat = next(seat for seat in range(1, MAX_PLAYERS + 1) if seat not in taken)
            db.add(Player(room_code=code, user_id=user_id, seat=seat, joined_at=now, answers={}))
    else:
        require(player is not None, 404, "room_missing")
        if kind == "start":
            require(phase == "lobby", 409, "room_expired" if phase == "expired" else "room_started")
            require(players[0].id == player.id, 403, "host_only")
            require(len(players) >= 2, 409, "need_players")
            room.questions = make_questions()
            room.starts_at = now_utc() + COUNTDOWN
        elif kind == "answer":
            key = str(command["round"] - 1)
            require(phase == "question" and index == command["round"] - 1, 409, "round_closed")
            require(key not in player.answers, 409, "already_answered")
            player.answers = {**player.answers, key: {"option": command["option"], "submitted_at": now.isoformat()}}
        elif room.starts_at is None:
            db.delete(player)
            if len(players) == 1:
                db.flush()
                db.delete(room)
        else:
            player.left_at = now
    return code


def write(db, user_id, request_id, command):
    # Lock account first, then the room. SQLite serializes writers using a no-op update.
    if db.get_bind().dialect.name == "sqlite":
        db.execute(update(User).where(User.id == user_id).values(updated_at=User.updated_at)
                   .execution_options(synchronize_session=False))
    active = db.scalar(select(User.is_active).where(User.id == user_id).with_for_update())
    require(active, 401, "session_expired")
    existing = db.get(Action, (user_id, request_id))
    if existing:
        require(existing.command == command, 409, "request_conflict")
        return existing.result
    now = now_utc()
    recent = db.scalar(select(func.count()).select_from(Action).where(
        Action.user_id == user_id, Action.created_at > now - RATE_WINDOW))
    require(recent < MAX_ACTIONS, 429, "rate_limited")
    try:
        result = {"code": change_room(db, user_id, command)}
    except HTTPException as error:
        if error.status_code >= 500:
            raise
        result = {"status": error.status_code, "detail": error.detail}
    db.add(Action(user_id=user_id, request_id=request_id, command=command, result=result, created_at=now))
    db.commit()
    return result


def delete_user_data(db, user_id):
    # Account deletion already holds the account lock. Use the same lock order as commands.
    codes = db.scalars(select(Player.room_code).where(Player.user_id == user_id).order_by(Player.room_code)).all()
    for code in codes:
        room = lock_room(db, code)
        db.execute(delete(Player).where(Player.room_code == code, Player.user_id == user_id))
        if room is not None and db.scalar(select(Player.id).where(Player.room_code == code).limit(1)) is None:
            db.delete(room)
    db.execute(delete(Action).where(Action.user_id == user_id))
