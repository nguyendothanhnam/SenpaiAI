"""Persistent room state and server-authoritative round transitions."""

from base64 import b64encode
from collections import defaultdict
from copy import deepcopy
from datetime import timedelta
from io import BytesIO
from secrets import choice
from threading import Lock
from time import monotonic
from uuid import uuid4

from fastapi import HTTPException
from PIL import Image
from sqlalchemy import delete, exists, func, or_, select, update
from sqlalchemy.exc import IntegrityError

from ..core.config import settings
from ..models.database import (
    MinigameLearningEvent, MinigameRoom as Room, MinigameRoomAction as Action, MinigameRoomAnswer as Answer,
    MinigameRoomPlayer as Player, MinigameRoomResult as Result, MinigameRoomRound as Round, User,
)
from . import avatar_media, minigame_rooms as legacy, room_games, room_phase_a, room_phase_b, room_rules
from .shiritori_lexicon import word_identity
from .shiritori_rules import LEVELS, level_allowed

CODE_PATTERN = f"^[{legacy.ALPHABET}]{{6}}(?:[{legacy.ALPHABET}]{{2}})?$"
COUNTDOWN = timedelta(seconds=3)
REVEAL = timedelta(seconds=4)
MAX_ATTEMPTS = 3
IP_WINDOW = 60
IP_FAILURES = 20
USER_FAILURES = 8
CREATE_LIMIT = 4
HEARTBEAT_SECONDS = 5
_addresses = {}
_address_lock = Lock()


def now_utc():
    return legacy.now_utc()


def reserve_join(address):
    current = monotonic()
    with _address_lock:
        for key in list(_addresses):
            if _addresses[key][-1] <= current - IP_WINDOW:
                del _addresses[key]
        recent = _addresses.get(address, ())
        live = [stamp for stamp in recent if stamp > current - IP_WINDOW]
        legacy.require(len(live) < IP_FAILURES and (address in _addresses or len(_addresses) < 4096), 429, "join_rate_limited")
        _addresses[address] = [*live, current]
    return current


def release_join(address, stamp):
    with _address_lock:
        if stamp in (recent := _addresses.get(address, [])):
            recent.remove(stamp)
            if not recent:
                _addresses.pop(address, None)


def utc(value):
    return legacy.aware(value)


def lock_room(db, code):
    if db.get_bind().dialect.name == "sqlite":
        db.execute(update(Room).where(Room.code == code).values(version=Room.version)
                   .execution_options(synchronize_session=False))
    return db.scalar(select(Room).where(Room.code == code).with_for_update().execution_options(populate_existing=True))


def members(db, room):
    return db.scalars(select(Player).where(Player.room_code == room.code).order_by(Player.id)).all()


def active(players):
    return [player for player in players if player.active_slot == 1]


def playing(players, room):
    return [player for player in players if player.playing_match == room.match_number]


def match_rounds(db, room):
    return db.scalars(select(Round).where(Round.room_code == room.code, Round.match_number == room.match_number)
                      .order_by(Round.number)).all()


def round_answers(db, round_id):
    answers = db.scalars(select(Answer).where(Answer.round_id == round_id).order_by(Answer.received_at, Answer.id)).all()
    if any("correct_order" in answer.submission for answer in answers):
        return sorted(answers, key=lambda answer: (utc(answer.received_at),
                      answer.submission.get("correct_order", answer.id), answer.id))
    return answers


def touch(player, room, now):
    if not player.last_seen_at or now - utc(player.last_seen_at) >= timedelta(seconds=HEARTBEAT_SECONDS):
        player.last_seen_at = now
        room.expires_at = now + timedelta(seconds=settings.room_idle_seconds)


def update_version(room):
    room.version += 1


def leave_player(room, player, now, kicked=False):
    player.active_slot = None
    player.left_at = now
    player.ready = False
    player.kicked = kicked
    update_version(room)


def make_round(db, room, number, public, answer_key, opens):
    deadline = opens + timedelta(seconds=room.settings["seconds"])
    db.add(Round(room_code=room.code, match_number=room.match_number, number=number, public=public,
                 answer_key=answer_key, starts_at=opens, deadline_at=deadline))


def preview_start(row):
    return utc(row.starts_at) - timedelta(milliseconds=row.answer_key.get("display_ms", 0))


def survivors(db, row, players):
    correct = {answer.player_id for answer in round_answers(db, row.id) if answer.correct}
    return [player for player in active(players) if player.id in correct]


def elapsed_ms(row, answer):
    return max(0, (utc(answer.received_at) - utc(row.starts_at)).total_seconds() * 1000)


def add_review(db, room, round_, answer):
    source = round_.answer_key.get("source")
    if not source or (answer.correct and "failed_text" not in answer.submission):
        return
    kind, source_id, level = source
    value = answer.submission.get("failed_text", answer.submission.get("text"))
    if value is None:
        value = round_.public["options"][answer.submission["option"]]
    db.add(MinigameLearningEvent(user_id=answer.user_id,
                                 event_key=f"room:{uuid4()}",
                                 game=room.game, source_type=kind, source_id=source_id, jlpt_level=level,
                                 action="wrong", answer=value[:120]))


def settle(db, room, round_, players, now):
    if round_.ended_at:
        return
    round_.ended_at = now
    position = 0
    for answer in ([] if room.game in room_phase_b.MODES else round_answers(db, round_.id)):
        if answer.correct:
            answer.score = round_points(db, room, round_, answer, position)
            position += 1
        player = next((row for row in players if row.id == answer.player_id), None)
        if player:
            player.score += answer.score
            add_review(db, room, round_, answer)
    update_version(room)
    room.wake_at = now + REVEAL


def round_points(db, room, round_, answer, position):
    elapsed = elapsed_ms(round_, answer)
    duration = (utc(round_.deadline_at) - utc(round_.starts_at)).total_seconds() * 1000
    if room.game == "memory":
        return room_phase_a.memory_points(len(round_.answer_key["sequence"]))
    if room.game == "missing":
        return room_phase_a.missing_points(elapsed)
    if room.game == "workshop":
        return room_phase_a.workshop_points(len(round_.answer_key["solution"]), position)
    if room.settings.get("score_version") != 2:
        return 100 if room.game == "shiritori" else room_games.legacy_race_score(position, max(0, elapsed), duration)
    if room.game == "shiritori":
        chain = db.scalar(select(func.count(Answer.id)).join(Round, Round.id == Answer.round_id).where(
            Answer.player_id == answer.player_id, Answer.correct.is_(True), Round.room_code == room.code,
            Round.match_number == room.match_number, Round.number < round_.number,
        ))
        return room_rules.shiritori_points(chain)
    if room.game == "cipher":
        base = room_rules.cipher_points(len(round_.answer_key["solution"]), hints=0)
    else:
        base = room_rules.falling_points(elapsed, duration)
    return room_rules.room_race_points(base, position)


def finish(db, room, players, now, reason, winner=None):
    if room.status != "playing":
        return
    rows = match_rounds(db, room)
    current = rows[room.current_round - 1]
    settle(db, room, current, players, now)
    db.flush()
    room.status = "finished"
    room.finished_at = now
    room.wake_at = None
    room.winner_seat = winner
    room.finish_reason = reason
    update_version(room)
    correct_times = defaultdict(list)
    last_submission = {}
    for row in rows[:room.current_round]:
        for answer in round_answers(db, row.id):
            last_submission[answer.player_id] = (-row.number, elapsed_ms(row, answer))
            if room.game in room_phase_b.MODES:
                correct_times[answer.player_id].extend(event["elapsed_ms"] for event in answer.submission["events"] if event["correct"])
            elif answer.correct:
                correct_times[answer.player_id].append(round(elapsed_ms(row, answer)))
    fighters = current.answer_key.get("battle", {}).get("fighters", {})

    def order(player):
        if room.game == "memory":
            return (-player.score, *last_submission.get(player.id, (0, 0)), player.left_at is not None)
        if room.game == "battle":
            fighter = fighters.get(str(player.seat), {})
            return (winner is not None and player.seat != winner, player.left_at is not None,
                    -fighter.get("hp", 0), -fighter.get("damage", 0))
        return (winner is not None and player.seat != winner, player.left_at is not None, -player.score)

    ranked = sorted(playing(players, room), key=order)
    if room.game in ("memory", *room_phase_b.MODES) and winner is None and ranked and not ranked[0].left_at:
        has_winner = len(ranked) == 1 or order(ranked[0]) != order(ranked[1])
        if has_winner and (room.game != "battle" or fighters.get(str(ranked[0].seat), {}).get("hp", 0) > 0):
            room.winner_seat = ranked[0].seat
    previous, rank = None, 0
    for index, player in enumerate(ranked, 1):
        key = order(player)
        if key != previous:
            previous, rank = key, index
        player.rank = rank
        times = correct_times[player.id]
        outcome = "left" if player.left_at else reason
        db.add(Result(room_code=room.code, match_number=room.match_number, user_id=player.user_id,
                      game=room.game, level=room.level, score=player.score, rank=rank, correct_count=len(times),
                      average_ms=round(sum(times) / len(times)) if times else None, outcome=outcome, finished_at=now))


def maintain_host(db, room, players, now):
    remaining = active(players)
    if room.status == "playing" and room.game == "battle":
        row = match_rounds(db, room)[room.current_round - 1]
        contenders = living(row.answer_key["battle"], remaining)
        if not remaining or (not row.ended_at and len(contenders) <= 1 and len(remaining) < len(playing(players, room))):
            finish(db, room, players, now, "forfeit", contenders[0].seat if len(contenders) == 1 else None)
    elif room.status == "playing" and (not remaining or len(remaining) == 1 and room.game not in ("memory", "wordsearch")):
        finish(db, room, players, now, "forfeit", remaining[0].seat if remaining else None)
    if not remaining:
        if room.status != "closed":
            room.status, room.wake_at = "closed", None
            update_version(room)
    elif all(player.seat != room.host_seat for player in remaining):
        candidates = [(p, profile_level(db.get(User, p.user_id))) for p in remaining]
        chosen, ceiling = next(((p, level) for p, level in candidates if level_allowed(room.level, level)), candidates[0])
        room.host_seat = chosen.seat
        if room.status == "lobby" and not level_allowed(room.level, ceiling):
            room.level = ceiling
            for player in remaining:
                player.ready = False
        update_version(room)


def advance(db, room, players, now):
    if room.status == "closed":
        return
    if now >= utc(room.expires_at):
        for player in active(players):
            leave_player(room, player, now)
        maintain_host(db, room, players, now)
        return
    if room.status in ("lobby", "playing"):
        limit = now - timedelta(seconds=settings.room_disconnect_seconds)
        for player in active(players):
            if utc(player.last_seen_at) <= limit:
                leave_player(room, player, now)
        maintain_host(db, room, players, now)
    while room.status == "playing" and room.wake_at and now >= utc(room.wake_at):
        advance_round(db, room, players)


def advance_round(db, room, players):
    rows = match_rounds(db, room)
    row = rows[room.current_round - 1]
    bound = utc(room.wake_at)
    grace = timedelta(milliseconds=room.settings["grace_ms"])
    if bound < utc(row.starts_at):
        room.wake_at = row.starts_at
        update_version(room)
    elif bound == utc(row.starts_at):
        room.wake_at = utc(row.deadline_at) + grace
        update_version(room)
    elif not row.ended_at:
        if room.game == "shiritori":
            opponent = next((p.seat for p in active(players) if p.seat != row.public["turn_seat"]), None)
            finish(db, room, players, bound, "timeout", opponent)
        else:
            if room.game in room_phase_b.MODES:
                row.answer_key = {**row.answer_key, "timed_out": True}
            settle(db, room, row, players, bound)
    else:
        if room.current_round >= len(rows) or (room.game == "memory" and len(survivors(db, row, players)) <= 1):
            finish(db, room, players, bound, "timeout" if row.answer_key.get("timed_out") else "completed")
        else:
            room.current_round += 1
            following = rows[room.current_round - 1]
            room.wake_at = preview_start(following) if room.game == "memory" else utc(following.deadline_at) + grace
            update_version(room)


def phase_for(room, row, now):
    if room.status != "playing":
        return {"closed": "expired"}.get(room.status, room.status)
    if now < utc(row.starts_at):
        if room.game == "memory" and now >= preview_start(row):
            return "showing"
        return "countdown"
    return "reveal" if row.ended_at else "question"


def view(db, room, owner, players, now):
    rows = match_rounds(db, room) if room.match_number else []
    current = rows[room.current_round - 1] if room.current_round else None
    phase = phase_for(room, current, now)
    deadline = room.wake_at if phase == "reveal" else None
    question = None
    if phase == "countdown":
        deadline = preview_start(current)
    elif phase in ("showing", "question", "reveal"):
        if phase == "showing":
            deadline = current.starts_at
        if phase == "question":
            deadline = current.deadline_at
        answers = round_answers(db, current.id)
        own = next((answer for answer in answers if answer.player_id == owner.id), None)
        question = {**current.public, "number": current.number,
                    "selection": own.submission.get("option") if own else None,
                    "attempts": own.attempts if own else 0}
        if room.game == "memory":
            previous = current.number - (1 if phase == "reveal" else 2)
            eligible = previous < 0 or owner in survivors(db, rows[previous], players)
            question["eliminated"] = not eligible
            if phase == "showing" and eligible:
                question["sequence"] = current.answer_key["sequence"]
        if room.game == "wordsearch":
            question["search"] = room_phase_b.project_search(current.answer_key["search"])
        if room.game == "battle":
            question["battle"] = room_phase_b.project_battle(current.answer_key["battle"])
        if room.game in room_phase_b.MODES and own:
            event = own.submission["events"][-1]
            question["feedback"] = "correct" if event["correct"] else "wrong"
        if phase == "reveal":
            for field in ("correct", "solution", "verdict", "played"):
                if field in current.answer_key:
                    question[field] = current.answer_key[field]
            if room.game in ("missing", "workshop"):
                first = next((answer.player_id for answer in answers if answer.correct), None)
                question["first_correct"] = next((player.seat for player in players if player.id == first), None)
    roster = (active(players) if room.status == "lobby"
              else [player for player in players if player.active_slot == 1 or player.playing_match == room.match_number])
    results = []
    if room.status == "finished":
        stats = db.scalars(select(Result).where(Result.room_code == room.code, Result.match_number == room.match_number)).all()
        seats = {p.id: p.seat for p in roster}
        for row in rows[:room.current_round]:
            results.append({"number": row.number, "prompt": row.public["prompt"],
                            **{field: row.answer_key[field] for field in ("correct", "solution", "verdict", "played")
                               if row.ended_at and field in row.answer_key},
                            "answers": [{"seat": seats[answer.player_id], "correct": answer.correct, "score": answer.score,
                                         "elapsed_ms": max(0, round((utc(answer.received_at) - utc(row.starts_at)).total_seconds() * 1000))}
                                        for answer in round_answers(db, row.id) if answer.player_id in seats]})
    else:
        stats = []
    stats_by_user = {result.user_id: result for result in stats}
    battle = current.answer_key.get("battle") if current and room.game == "battle" else None
    recipes = None
    if room.game == "workshop" and room.status == "finished":
        recipes = sorted(set(db.scalars(select(Answer.submission["recipe"].as_string()).join(
            Round, Answer.round_id == Round.id).where(Answer.user_id == owner.user_id, Answer.correct.is_(True),
            Round.ended_at.is_not(None), Answer.submission["recipe"].as_string().is_not(None))).all()))
    return {
        "code": room.code, "status": room.status, "phase": phase, "version": room.version, "game": room.game,
        "mode": room.mode, "level": room.level,
        "settings": {key: value for key, value in room.settings.items() if key != "score_version"}, "match": room.match_number,
        "server_time_ms": legacy.timestamp(now), "deadline_ms": legacy.timestamp(utc(deadline)) if deadline else None,
        "rounds": room.settings["rounds"], "host": room.host_seat, "question": question, "results": results,
        "winner": room.winner_seat, "finish_reason": room.finish_reason,
        **({"search_results": room_phase_b.project_search(current.answer_key["search"])["clues"]}
           if current and room.status == "finished" and room.game == "wordsearch" else {}),
        **({"recipes": recipes} if recipes is not None else {}),
        "players": [{"seat": p.seat, "you": p.id == owner.id, "score": p.score, "left": p.left_at is not None,
                     "name": p.display_name, "avatar": p.avatar, "ready": p.ready, "rank": p.rank,
                     **battle_player(battle, p, owner),
                     **({"correct_count": stats_by_user[p.user_id].correct_count,
                         "average_ms": stats_by_user[p.user_id].average_ms} if p.user_id in stats_by_user else {})}
                    for p in roster],
    }


def setup_player(player, user, now):
    name = "".join(char for char in user.username if char.isprintable()).strip()[:64]
    player.display_name = name if name and "@" not in name else None
    player.avatar = {"type": "preset" if user.avatar_code else "initials", "code": user.avatar_code, "color": user.avatar_color}
    if user.avatar_type == "upload":
        # Keep a small sanitized copy so replacing the original avatar cannot
        # change a previous entry or expose the private avatar file path.
        try:
            raw = avatar_media.read_avatar(user.avatar_upload_key)
            if raw:
                with Image.open(BytesIO(raw)) as image:
                    image.thumbnail((40, 40))
                    output = BytesIO()
                    image.save(output, "WEBP", quality=68)
                player.avatar = {"type": "upload", "image": b64encode(output.getvalue()).decode("ascii")}
        except (OSError, ValueError):
            pass
    player.joined_at = player.last_seen_at = now
    player.left_at = None
    player.ready = player.kicked = False
    player.rank = None
    player.score = 0
    player.active_slot = 1


def active_code(db, user_id):
    return db.scalar(select(Player.room_code).where(Player.user_id == user_id, Player.active_slot == 1))


def profile_level(user):
    return user.current_jlpt_level if user and user.current_jlpt_level in LEVELS else "N5"


def create_room(db, user, command, now):
    legacy.require(active_code(db, user.id) is None, 409, "active_room")
    level = command.get("level") or "N5"
    ceiling = profile_level(user)
    legacy.require(level_allowed(level, ceiling), 409, "level_locked")
    game = command.get("game") or "falling"
    valid_mode = {**room_phase_a.MODES, **room_phase_b.MODES,
                  "falling": ("reading", "meaning"), "cipher": ("kana",), "shiritori": ("duel",)}[game]
    mode = command.get("mode") or valid_mode[0]
    legacy.require(mode in valid_mode, 422, "invalid_mode")
    rounds = command.get("rounds") or settings.room_rounds
    max_players = command.get("max_players") or settings.room_max_players
    if game == "shiritori":
        rounds *= 2
        max_players = 2
    legacy.require(max_players <= settings.room_max_players, 422, "invalid_settings")
    config = {"rounds": rounds, "seconds": command.get("seconds") or settings.room_round_seconds,
              "max_players": max_players, "grace_ms": settings.room_grace_ms, "score_version": 2}
    if game in room_phase_a.MODES:
        limits = room_phase_a.CONFIG[game]
        config.update(difficulty=command.get("difficulty") or room_phase_a.CONFIG["defaultDifficulty"], grace_ms=0,
                      max_players=command.get("max_players") or min(max_players, limits["maxPlayers"]))
        legacy.require(config["max_players"] <= limits["maxPlayers"]
                       and limits["minRounds"] <= config["rounds"] <= limits["maxRounds"]
                       and limits["minSeconds"] <= config["seconds"] <= limits["maxSeconds"], 422, "invalid_settings")
    elif game in room_phase_b.MODES:
        limits = room_phase_b.CONFIG[game]
        config.update(difficulty=command.get("difficulty") or room_phase_b.CONFIG["defaultDifficulty"], grace_ms=0,
                      seconds=command.get("seconds") or limits["defaultSeconds"],
                      rounds=command.get("rounds") or limits["rounds"],
                      max_players=command.get("max_players") or min(max_players, limits["maxPlayers"]))
        legacy.require(config["max_players"] <= limits["maxPlayers"] and config["rounds"] == limits["rounds"]
                       and limits["minSeconds"] <= config["seconds"] <= limits["maxSeconds"], 422, "invalid_settings")
    for _ in range(6):
        code = "".join(choice(legacy.ALPHABET) for _ in range(6))
        room = Room(code=code, created_at=now, questions=[], game=game, mode=mode, level=level, settings=config,
                    status="lobby", version=1, host_seat=1, match_number=0, current_round=0,
                    expires_at=now + timedelta(seconds=settings.room_idle_seconds))
        room_games.validate_bank(db, room)
        try:
            with db.begin_nested():
                db.add(room)
                db.flush()
        except IntegrityError:
            if db.get(Room, code) is None:
                raise
            continue
        player = Player(room_code=code, user_id=user.id, seat=1, answers={})
        setup_player(player, user, now)
        db.add(player)
        return room
    raise HTTPException(503, "unavailable")


def start_match(db, room, players, now):
    legacy.require(len(players) >= 2, 409, "need_players")
    legacy.require(all(p.ready for p in players), 409, "not_ready")
    bank = room_games.questions(db, room, players[0].seat)
    now = max(now, now_utc())
    room.status, room.starts_at, room.finished_at = "playing", now + COUNTDOWN, None
    room.finish_reason, room.winner_seat = None, None
    room.match_number += 1
    for p in players:
        p.score, p.rank, p.playing_match = 0, None, room.match_number
    duration = timedelta(seconds=room.settings["seconds"]) + timedelta(milliseconds=room.settings["grace_ms"]) + REVEAL
    opens = room.starts_at
    for index, (public, key) in enumerate(bank, 1):
        opens += timedelta(milliseconds=key.get("display_ms", 0))
        if room.game == "battle":
            board = key["battle"]
            board["fighters"] = {str(player.seat): {"hp": board["max_hp"], "damage": 0, "combo": 0,
                                                   "last_hit_ms": None, "cooldown_until_ms": 0} for player in players}
        make_round(db, room, index, public, key, opens)
        opens += duration
    room.current_round = 1
    room.wake_at = room.starts_at
    update_version(room)


def answer_round(db, room, players, owner, command, received, now):
    legacy.require(room.status == "playing" and command["round"] == room.current_round
                   and command.get("match", 1) == room.match_number, 409, "round_closed")
    rows = match_rounds(db, room)
    row = rows[room.current_round - 1]
    cutoff = utc(row.deadline_at) + timedelta(milliseconds=room.settings["grace_ms"])
    legacy.require(not row.ended_at and utc(row.starts_at) <= received < cutoff, 409, "round_closed")
    existing = db.scalar(select(Answer).where(Answer.round_id == row.id, Answer.player_id == owner.id))
    if room.game in room_phase_b.MODES:
        answer_phase_b(db, room, row, players, owner, command, existing, received, now)
        return
    if room.game in room_phase_a.MODES:
        if room.game == "memory" and row.number > 1:
            legacy.require(owner in survivors(db, rows[row.number - 2], players), 409, "not_your_turn")
        answer_phase_a(db, room, row, owner, command, existing, received)
        return
    cap = MAX_ATTEMPTS if room.game == "cipher" else 1
    legacy.require(existing is None or existing.attempts < cap, 409, "already_answered")
    word, verdict = None, None
    if room.game == "falling":
        option = command.get("option")
        legacy.require(option is not None and command.get("text") is None, 422, "invalid_answer")
        submission = {"option": option}
        correct = option == row.answer_key["correct"]
    else:
        value = command.get("text")
        legacy.require(bool(value and value.strip()) and command.get("option") is None, 422, "invalid_answer")
        submission = {"text": value.strip()}
        if room.game == "cipher":
            correct = room_rules.solve_cipher({"plain": row.answer_key["solution"]}, value)
        else:
            legacy.require(row.public["turn_seat"] == owner.seat, 409, "not_your_turn")
            word, verdict = room_games.check_word(db, room.level, row.public, row.answer_key, value)
            correct = verdict is None
    if existing:
        existing.attempts += 1
        attempts = [*existing.submission.get("tried", [existing.submission["text"]]), submission["text"]]
        if existing.correct:
            existing.submission = {**existing.submission, "tried": attempts,
                                   **({"failed_text": submission["text"]} if not correct else {})}
        else:
            existing.submission = {**submission, "tried": attempts, "failed_text": existing.submission["text"]}
            existing.received_at = received
            existing.correct = correct
    else:
        db.add(Answer(round_id=row.id, player_id=owner.id, user_id=owner.user_id, submission=submission,
                      received_at=received, correct=correct, score=0, attempts=1))
    update_version(room)
    if room.game != "shiritori":
        return
    db.flush()
    other = next(player for player in active(players) if player.id != owner.id)
    row.answer_key = {**row.answer_key, "verdict": verdict, "played": word.word if word else None}
    if not correct:
        finish(db, room, players, now, "invalid_word", other.seat)
        return
    settle(db, room, row, players, now)
    if row.number < room.settings["rounds"]:
        opens = room.wake_at
        used = [*row.answer_key["used"], word.reading, word_identity(word.id)]
        public, key = room_games.shiritori_prompt(word, other.seat, used)
        make_round(db, room, row.number + 1, public, key, opens)


def answer_phase_a(db, room, row, player, command, existing, received):
    cap = room_phase_a.CONFIG["workshop"]["attempts"] if room.game == "workshop" else 1
    legacy.require(existing is None or existing.attempts < cap, 409, "already_answered")
    key = row.answer_key
    if room.game == "memory":
        sequence = command.get("sequence")
        legacy.require(sequence is not None and len(sequence) == len(key["sequence"])
                       and all(kana in row.public["memory_grid"] for kana in sequence), 422, "invalid_answer")
        submission, correct = {"sequence": sequence}, room_phase_a.memory_matches(key["sequence"], sequence)
    elif room.game == "missing":
        option = command.get("option")
        legacy.require(option is not None, 422, "invalid_answer")
        submission, correct = {"option": option}, option == key["correct"]
    else:
        selected = command.get("cards")
        cards = row.public["cards"]
        legacy.require(selected is not None and len(selected) == row.public["answer_length"]
                       and len(set(selected)) == len(selected) and max(selected) < len(cards), 422, "invalid_answer")
        correct = room_phase_a.workshop_matches(key["solution"], cards, selected)
        submission = {"cards": selected}
        if correct and (existing is None or not existing.correct):
            order = key.get("correct_count", 0) + 1
            row.answer_key = {**key, "correct_count": order}
            submission.update(recipe=key["recipe"], correct_order=order)
    if existing:
        tried = [*existing.submission.get("tried", [existing.submission["cards"]]), submission["cards"]]
        existing.attempts += 1
        if not existing.correct:
            existing.submission, existing.received_at, existing.correct = submission, received, correct
        existing.submission = {**existing.submission, "tried": tried}
    else:
        db.add(Answer(round_id=row.id, player_id=player.id, user_id=player.user_id, submission=submission,
                      received_at=received, correct=correct, score=0, attempts=1))
    update_version(room)


def living(board, players):
    return [player for player in players if board["fighters"].get(str(player.seat), {}).get("hp", 0) > 0]


def battle_player(board, player, owner):
    if not board or str(player.seat) not in board["fighters"]:
        return {}
    fighter = board["fighters"][str(player.seat)]
    visible = {"hp": fighter["hp"], "max_hp": board["max_hp"], "damage": fighter["damage"]}
    if player.id == owner.id:
        visible.update(combo=fighter["combo"], cooldown_until_ms=fighter["cooldown_until_ms"])
    return visible


def answer_phase_b(db, room, row, players, player, command, existing, received, now):
    stamp = legacy.timestamp(received)
    elapsed = round((received - utc(row.starts_at)).total_seconds() * 1000)
    previous = existing.submission["events"] if existing else []
    if room.game == "wordsearch":
        path = command.get("path")
        legacy.require(path is not None, 422, "invalid_answer")
        limits = room_phase_b.CONFIG["wordsearch"]
        misses = sum(not event["correct"] and stamp - event["at_ms"] < limits["wrongWindowMs"] for event in previous)
        legacy.require(misses < limits["wrongLimit"], 429, "rate_limited")
        board = row.answer_key["search"]
        kind, word = room_phase_b.search_match(board, [[cell["row"], cell["col"]] for cell in path])
        legacy.require(kind != "ignored", 409, "already_answered")
        points = room_phase_b.search_points(len(word["text"])) if word else 0
        claims = {**board["claims"], **({str(word["id"]): player.seat} if word else {})}
        if word:
            row.answer_key = {**row.answer_key, "search": {**board, "claims": claims}}
        complete = len(claims) == len(board["words"])
        action = {"path": path}
    else:
        pair = command.get("pair")
        legacy.require(pair is not None, 422, "invalid_answer")
        board = deepcopy(row.answer_key["battle"])
        alive = living(board, active(players))
        legacy.require(player in alive, 409, "not_your_turn")
        fighter = board["fighters"][str(player.seat)]
        kind, matched = room_phase_b.battle_match(board["pairs"], pair["word_id"], pair["meaning_id"])
        legacy.require(kind != "ignored", 409, "already_answered")
        legacy.require(stamp >= fighter["cooldown_until_ms"], 429, "rate_limited")
        points = 0
        if matched:
            prior = fighter["last_hit_ms"]
            fighter["combo"] = room_phase_b.battle_combo(fighter["combo"], stamp - prior if prior is not None else None)
            fighter["last_hit_ms"] = stamp if prior is None else max(prior, stamp)
            damage = room_phase_b.battle_damage(fighter["combo"])
            points = room_phase_b.battle_points(damage)
            for opponent in alive:
                if opponent.id != player.id:
                    target = board["fighters"][str(opponent.seat)]
                    applied = min(target["hp"], damage)
                    target["hp"] -= applied
                    fighter["damage"] += applied
            board["pairs"].remove(matched)
            board["words"] = [tile for tile in board["words"] if tile["id"] != pair["word_id"]]
            board["meanings"] = [tile for tile in board["meanings"] if tile["id"] != pair["meaning_id"]]
            if len(board["pairs"]) <= board["size"] - 2 and len(board["reserve"]) >= 2:
                room_phase_b.battle_refill(board, 2, room_games.random)
        else:
            fighter["combo"], fighter["last_hit_ms"] = 0, None
            fighter["cooldown_until_ms"] = stamp + room_phase_b.CONFIG["battle"]["wrongCooldownMs"]
        row.answer_key = {**row.answer_key, "battle": board}
        complete = len(living(board, alive)) <= 1 or (not board["pairs"] and len(board["reserve"]) < 2)
        action = {"pair": pair}
    event = {**action, "at_ms": stamp, "elapsed_ms": elapsed, "correct": points > 0, "score": points}
    if existing:
        if points and not existing.correct:
            existing.received_at = received
        existing.correct = existing.correct or points > 0
        existing.attempts += 1
        existing.score += points
        existing.submission = {"events": [*previous, event]}
    else:
        db.add(Answer(round_id=row.id, player_id=player.id, user_id=player.user_id, submission={"events": [event]},
                      received_at=received, correct=points > 0, score=points, attempts=1))
    player.score += points
    if complete:
        settle(db, room, row, players, now)
    else:
        update_version(room)


def change(db, user, command, received):
    kind, code = command["kind"], command.get("code")
    if kind == "create":
        return {"code": create_room(db, user, command, now_utc()).code}
    room = lock_room(db, code)
    legacy.require(room is not None, 404, "room_missing")
    if not room.game:
        legacy.require(kind in ("join", "start", "answer", "leave"), 409, "room_started")
        return {"code": legacy.change_room(db, user.id, command)}
    players = members(db, room)
    now = now_utc()
    advance(db, room, players, min(received, now) if kind == "answer" else now)
    mine = next((p for p in players if p.user_id == user.id), None)
    owner = mine if mine and mine.active_slot == 1 else None
    if kind == "join":
        legacy.require(room.status != "closed", 409, "room_expired")
        if owner is None:
            legacy.require(not mine or not mine.kicked, 403, "room_missing")
            legacy.require(room.status == "lobby", 409, "room_started")
            legacy.require(active_code(db, user.id) is None, 409, "active_room")
            legacy.require(len(active(players)) < room.settings["max_players"], 409, "room_full")
            owner = mine or Player(room_code=code, user_id=user.id, seat=max((p.seat for p in players), default=0) + 1, answers={})
            setup_player(owner, user, now)
            db.add(owner)
            update_version(room)
        touch(owner, room, now)
        ceiling = profile_level(user)
        return {"code": code, **({"warning": "level_above_profile"} if not level_allowed(room.level, ceiling) else {})}
    legacy.require(owner is not None, 404, "room_missing")
    if kind in ("start", "kick", "close", "rematch"):
        legacy.require(room.host_seat == owner.seat, 403, "host_only")
    if kind == "ready":
        legacy.require(room.status == "lobby", 409, "room_started")
        if owner.ready != command["ready"]:
            owner.ready = command["ready"]
            update_version(room)
    elif kind == "start":
        legacy.require(room.status == "lobby", 409, "room_started")
        ceiling = profile_level(user)
        legacy.require(level_allowed(room.level, ceiling), 409, "level_locked")
        start_match(db, room, active(players), now)
    elif kind == "answer":
        answer_round(db, room, players, owner, command, received, now)
    elif kind == "leave":
        leave_player(room, owner, now)
        maintain_host(db, room, players, now)
    elif kind == "kick":
        legacy.require(room.status in ("lobby", "finished"), 409, "room_started")
        target = next((p for p in active(players) if p.seat == command["seat"] and p.id != owner.id), None)
        legacy.require(target is not None, 404, "room_missing")
        leave_player(room, target, now, kicked=True)
    elif kind == "close":
        for player in active(players):
            leave_player(room, player, now)
        maintain_host(db, room, players, now)
    elif kind == "rematch":
        legacy.require(room.status == "finished", 409, "room_started")
        for player in active(players):
            player.ready, player.rank, player.score = False, None, 0
            player.last_seen_at = now
        room.status, room.current_round, room.starts_at = "lobby", 0, None
        ceiling = profile_level(user)
        if not level_allowed(room.level, ceiling):
            room.level = ceiling
        room.winner_seat, room.finish_reason, room.finished_at = None, None, None
        update_version(room)
    if owner.active_slot:
        touch(owner, room, now)
    return {"code": code}


def write(db, user_id, request_id, command, address="", received=None):
    received = received or now_utc()
    if db.get_bind().dialect.name == "sqlite":
        db.execute(update(User).where(User.id == user_id).values(updated_at=User.updated_at)
                   .execution_options(synchronize_session=False))
    # PostgreSQL FOR NO KEY UPDATE serializes this account's commands while a
    # different room transaction can still write a result referencing the user.
    user = db.scalar(select(User).where(User.id == user_id).with_for_update(key_share=True).execution_options(populate_existing=True))
    legacy.require(user is not None and user.is_active, 401, "session_expired")
    previous = db.get(Action, (user_id, request_id))
    if previous:
        legacy.require(previous.command == command, 409, "request_conflict")
        return previous.result
    now = now_utc()
    own = select(func.count()).select_from(Action).where(Action.user_id == user_id)
    recent = db.scalar(own.where(Action.created_at > now - legacy.RATE_WINDOW))
    legacy.require(recent < legacy.MAX_ACTIONS, 429, "rate_limited")
    kind = command["kind"]
    recent_kind = own.where(Action.created_at > now - timedelta(seconds=60), Action.command["kind"].as_string() == kind)
    if kind == "create":
        legacy.require(db.scalar(recent_kind) < CREATE_LIMIT, 429, "rate_limited")
    elif kind == "join":
        failures = recent_kind.where(Action.result["status"].as_integer() >= 400)
        legacy.require(db.scalar(failures) < USER_FAILURES, 429, "join_rate_limited")
    stamp = reserve_join(address) if kind == "join" else None
    try:
        result = change(db, user, command, received)
    except HTTPException as error:
        if error.status_code >= 500:
            raise
        result = {"status": error.status_code, "detail": error.detail, **({"code": command["code"]} if command.get("code") else {})}
    else:
        if stamp is not None:
            release_join(address, stamp)
    db.add(Action(user_id=user_id, request_id=request_id, command=command, result=result, created_at=now))
    db.commit()
    return result


def read(db, user_id, code, heartbeat=True):
    known = db.scalar(select(Player.id).where(Player.room_code == code, Player.user_id == user_id, Player.left_at.is_(None)))
    legacy.require(known is not None, 404, "room_missing")
    room = lock_room(db, code)
    legacy.require(room is not None, 404, "room_missing")
    if not room.game:
        return legacy.snapshot(db, user_id, code)
    players = members(db, room)
    owner = next((p for p in active(players) if p.user_id == user_id), None)
    legacy.require(owner is not None, 404, "room_missing")
    now = now_utc()
    advance(db, room, players, now)
    if not owner.active_slot:
        db.commit()
        raise HTTPException(404, "room_missing")
    if heartbeat:
        touch(owner, room, now)
    db.flush()
    result = view(db, room, owner, players, now)
    db.commit()
    return result


def sweep(sessions):
    changed = []
    now = now_utc()
    stale = now - timedelta(seconds=settings.room_disconnect_seconds)
    with sessions() as db:
        codes = db.scalars(select(Room.code).where(Room.status != "closed", or_(
            Room.expires_at <= now, Room.wake_at <= now,
            Room.status.in_(("lobby", "playing")) & exists(
                select(Player.id).where(Player.room_code == Room.code, Player.active_slot == 1, Player.last_seen_at <= stale))
        )).order_by(Room.code).limit(100)).all()
    for code in codes:
        with sessions() as db:
            room = lock_room(db, code)
            if room is None or not room.game:
                continue
            before = room.version
            advance(db, room, members(db, room), now)
            after = room.version
            db.commit()
            if after != before:
                changed.append(code)
    return changed


def delete_user_data(db, user_id):
    now = now_utc()
    codes = db.scalars(select(Player.room_code).where(Player.user_id == user_id).order_by(Player.room_code)).all()
    for code in codes:
        room = lock_room(db, code)
        if room is None or not room.game:
            continue
        players = members(db, room)
        owner = next(player for player in players if player.user_id == user_id)
        db.execute(delete(Answer).where(Answer.user_id == user_id))
        if owner.active_slot:
            leave_player(room, owner, now)
        if room.game in room_phase_b.MODES:
            for row in db.scalars(select(Round).where(Round.room_code == code)):
                key = row.answer_key
                if room.game == "wordsearch":
                    board = key["search"]
                    claims = {clue: None if seat == owner.seat else seat for clue, seat in board["claims"].items()}
                    row.answer_key = {**key, "search": {**board, "claims": claims}}
                else:
                    board = key["battle"]
                    fighters = {seat: state for seat, state in board["fighters"].items() if seat != str(owner.seat)}
                    row.answer_key = {**key, "battle": {**board, "fighters": fighters}}
            if room.winner_seat == owner.seat:
                room.winner_seat = None
            update_version(room)
        owner.playing_match = None
        maintain_host(db, room, players, now)
    db.flush()
    db.execute(delete(Result).where(Result.user_id == user_id))
    # The legacy cleanup removes shared rooms once their last player/account
    # disappears. Remove normalized children explicitly for SQLite without FKs.
    for code in codes:
        if db.scalar(select(Player.id).where(Player.room_code == code, Player.user_id != user_id).limit(1)) is None:
            db.execute(delete(Round).where(Round.room_code == code))
    legacy.delete_user_data(db, user_id)
    return codes
