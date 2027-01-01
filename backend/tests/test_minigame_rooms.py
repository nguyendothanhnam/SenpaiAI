from concurrent.futures import ThreadPoolExecutor
from base64 import b64decode
from contextlib import ExitStack
from datetime import datetime, timedelta, timezone
import importlib.util
import io
import json
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4
from zipfile import ZipFile

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from PIL import Image
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, inspect, select
from sqlalchemy.orm import sessionmaker
from starlette.websockets import WebSocketDisconnect

from app.api.auth import router as auth_router
from app.api.minigame_rooms import room_sessions, router
from app.core.auth import create_access_token
from app.core.database import Base, get_db
from app.models.database import (
    MinigameLearningEvent, MinigameRewardRound, MinigameRoom as Room, MinigameRoomAnswer as Answer,
    MinigameRoomPlayer as Player, MinigameRoomResult as Result, MinigameRoomRound as Round, PointTransaction, User,
)
from app.services import room_games, room_matches as rooms
from app.services.badges import progress
from app.services.shiritori_lexicon import get_lexicon
from app.services.shiritori_rules import last_kana

PREFIX = "/api/minigames/rooms"


@pytest.fixture
def game(tmp_path, monkeypatch):
    engine = create_engine(f"sqlite:///{(tmp_path / 'rooms.sqlite').as_posix()}")

    @event.listens_for(engine, "connect")
    def foreign_keys(connection, _):
        connection.create_function("char_length", 1, len)
        connection.execute("PRAGMA foreign_keys=ON")

    Base.metadata.create_all(engine)
    sessions = sessionmaker(engine, autoflush=False)
    with sessions.begin() as db:
        db.add_all(User(id=i, email=f"room{i}@example.test", username=f"room{i}", hashed_password="unused",
                        current_jlpt_level="N4" if i == 1 else "N5", avatar_code="sakura")
                   for i in range(1, 17))

    def db_override():
        with sessions() as db:
            yield db

    clock = [datetime(2026, 12, 5, tzinfo=timezone.utc)]
    monkeypatch.setattr(rooms, "now_utc", lambda: clock[0])
    monkeypatch.setattr(rooms.legacy, "now_utc", lambda: clock[0])
    monkeypatch.setattr(rooms, "_addresses", {})
    monkeypatch.setattr(rooms.settings, "room_disconnect_seconds", 120)
    app = FastAPI()
    app.include_router(router, prefix="/api")
    app.include_router(auth_router, prefix="/api")
    app.dependency_overrides[get_db] = db_override
    app.dependency_overrides[room_sessions] = lambda: sessions
    with TestClient(app) as client:
        yield client, sessions, clock
    engine.dispose()


def token(user):
    return create_access_token({"sub": f"room{user}@example.test"})


def auth(user):
    return {"Authorization": f"Bearer {token(user)}"}


def action(client, user, kind, key=None, **fields):
    return client.post(f"{PREFIX}/actions", headers=auth(user),
                       json={"kind": kind, "request_id": key or str(uuid4()), **fields})


def success(response):
    assert response.status_code == 200, response.text
    return response.json()


def detail(response, status, message):
    assert response.status_code == status, response.text
    assert response.json() == {"detail": message}


def read(client, user, code, **params):
    return client.get(f"{PREFIX}/{code}", headers=auth(user), params=params)


def create(client, user=1, **fields):
    return success(action(client, user, "create", **fields))["code"]


def ready(client, code, *users):
    for user in users:
        success(action(client, user, "ready", code=code, ready=True))


def start(client, **options):
    code = create(client, **options)
    success(action(client, 2, "join", code=code))
    ready(client, code, 1, 2)
    success(action(client, 1, "start", code=code))
    return code


def playing_question(sessions, code, number=1):
    with sessions() as db:
        return db.scalar(select(Round).where(Round.room_code == code, Round.number == number).order_by(Round.match_number.desc()))


def start_with_three(client, **options):
    code = create(client, **options)
    for user in (2, 3):
        success(action(client, user, "join", code=code))
    ready(client, code, 1, 2, 3)
    success(action(client, 1, "start", code=code))
    return code


def search_path(word, reverse=False):
    cells = word["cells"][::-1] if reverse else word["cells"]
    return [{"row": row, "col": col} for row, col in cells]


def pair_payload(pair):
    return {key: pair[key] for key in ("word_id", "meaning_id")}


def test_wordsearch_shared_grid_atomic_claims_wrong_limit_and_account_cleanup(game):
    client, sessions, clock = game
    code = start(client, game="wordsearch", mode="katakana", difficulty="hard", seconds=30)
    row = playing_question(sessions, code)
    clock[0] = rooms.utc(row.starts_at)
    board = row.answer_key["search"]
    question = success(read(client, 1, code))["question"]
    assert set(question["search"]) == {"grid", "reverse", "clues"}
    assert all(set(clue) == {"id", "meaning", "length", "claimed", "seat"} for clue in question["search"]["clues"])
    assert question["search"] == success(read(client, 2, code))["question"]["search"]
    word = board["words"][0]
    path = search_path(word, reverse=True)
    keys = {user: str(uuid4()) for user in (1, 2)}
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = dict(zip(keys, pool.map(lambda user: action(client, user, "answer", keys[user], code=code, round=1, path=path), keys)))
    assert sorted(response.status_code for response in responses.values()) == [200, 409]
    winner = next(user for user, response in responses.items() if response.status_code == 200)
    other = 3 - winner
    detail(responses[other], 409, "already_answered")
    success(action(client, winner, "answer", keys[winner], code=code, round=1, path=path))
    with client.websocket_connect(f"{PREFIX}/{code}/live") as socket:
        socket.send_text(token(other))
        update = socket.receive_json()
        assert update["question"]["search"]["clues"][0]["seat"] == winner
        assert update["players"][winner - 1]["score"] == 30 * len(word["text"])
        assert "cells" not in update["question"] and "words" not in update["question"]["search"]
    wrong = [{"row": 0, "col": 0}, {"row": 0, "col": 2}, {"row": 1, "col": 2}]
    for _ in range(4):
        result = success(action(client, other, "answer", code=code, round=1, path=wrong))["room"]
        assert result["question"]["feedback"] == "wrong"
    detail(action(client, other, "answer", code=code, round=1, path=search_path(board["words"][1])), 429, "rate_limited")
    clock[0] += timedelta(seconds=8)
    for target in board["words"][1:]:
        result = success(action(client, other, "answer", code=code, round=1, path=search_path(target)))["room"]
    assert result["phase"] == "reveal"
    assert all(clue["claimed"] for clue in result["question"]["search"]["clues"])
    clock[0] += rooms.REVEAL
    result = success(read(client, winner, code))
    assert result["phase"] == "finished"
    assert result["players"][other - 1]["correct_count"] == len(board["words"]) - 1
    assert result["search_results"][0]["seat"] == winner
    exported = success(client.get("/api/auth/me/export", headers=auth(winner)))["minigame_rooms"]["answers"]
    assert exported[0]["submission"]["events"][0]["path"] == path
    assert client.delete("/api/auth/me", headers=auth(winner)).status_code == 204
    result = success(read(client, other, code))
    assert result["search_results"][0]["seat"] is None and result["search_results"][0]["claimed"]


@pytest.mark.parametrize("solo", [False, True])
def test_wordsearch_normal_reverse_leave_and_timeout(game, solo):
    client, sessions, clock = game
    code = start_with_three(client, game="wordsearch", difficulty="normal", seconds=15)
    row = playing_question(sessions, code)
    word = row.answer_key["search"]["words"][0]
    clock[0] = rooms.utc(row.starts_at)
    wrong = success(action(client, 1, "answer", code=code, round=1, path=search_path(word, reverse=True)))
    assert wrong["room"]["question"]["feedback"] == "wrong"
    assert success(action(client, 3, "leave", code=code))["room"] is None
    assert success(read(client, 2, code))["phase"] == "question"
    if solo:
        assert success(action(client, 2, "leave", code=code))["room"] is None
        assert success(read(client, 1, code))["phase"] == "question"
    clock[0] = rooms.utc(row.deadline_at)
    detail(action(client, 1, "answer", code=code, round=1, path=search_path(word)), 409, "round_closed")
    clock[0] += rooms.REVEAL
    final = success(read(client, 1, code))
    assert final["finish_reason"] == "timeout"
    assert final["winner"] == (1 if solo else None)
    assert [player["rank"] for player in final["players"]] == ([1, 2, 2] if solo else [1, 1, 3])


def test_battle_atomic_match_damage_to_all_refill_and_knockout(game, monkeypatch):
    client, sessions, clock = game
    monkeypatch.setitem(rooms.room_phase_b.CONFIG["battle"], "initialHp", 55)
    code = start_with_three(client, game="battle", difficulty="hard", seconds=30)
    row = playing_question(sessions, code)
    clock[0] = rooms.utc(row.starts_at)
    private = row.answer_key["battle"]
    view = success(read(client, 1, code))["question"]["battle"]
    assert set(view) == {"words", "meanings"}
    assert not {tile["id"] for tile in view["words"]} & {tile["id"] for tile in view["meanings"]}
    pair = pair_payload(private["pairs"][0])
    keys = {user: str(uuid4()) for user in (1, 2)}
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = dict(zip(keys, pool.map(lambda user: action(client, user, "answer", keys[user], code=code, round=1, pair=pair), keys)))
    assert sorted(response.status_code for response in responses.values()) == [200, 409]
    winner = next(user for user, response in responses.items() if response.status_code == 200)
    success(action(client, winner, "answer", keys[winner], code=code, round=1, pair=pair))
    result = success(read(client, winner, code))
    assert [player["hp"] for player in result["players"]] == [55 if user == winner else 30 for user in (1, 2, 3)]
    assert result["players"][winner - 1]["damage"] == 50
    assert len(result["question"]["battle"]["words"]) == 4
    assert pair["word_id"] not in {entry["id"] for entry in result["question"]["battle"]["words"]}
    row = playing_question(sessions, code)
    another = pair_payload(row.answer_key["battle"]["pairs"][0])
    clock[0] += timedelta(milliseconds=1)
    result = success(action(client, winner, "answer", code=code, round=1, pair=another))["room"]
    assert result["phase"] == "reveal" and result["players"][winner - 1]["damage"] == 110
    assert len(result["question"]["battle"]["words"]) == 5
    assert len(playing_question(sessions, code).answer_key["battle"]["reserve"]) == len(private["reserve"]) - 2
    clock[0] += rooms.REVEAL
    final = success(read(client, winner, code))
    assert final["winner"] == winner and final["finish_reason"] == "completed"
    owner = final["players"][winner - 1]
    assert owner["score"] == 220 and owner["correct_count"] == 2 and owner["hp"] == 55
    with sessions() as db:
        assert db.query(MinigameRewardRound).count() == db.query(PointTransaction).count() == 0


def test_battle_cooldown_and_timeout_breaks_hp_tie_by_actual_damage(game):
    client, sessions, clock = game
    code = start_with_three(client, game="battle", seconds=30)
    row = playing_question(sessions, code)
    clock[0] = rooms.utc(row.starts_at)
    pairs = row.answer_key["battle"]["pairs"]
    success(action(client, 1, "answer", code=code, round=1, pair=pair_payload(pairs[0])))
    wrong = {"word_id": pairs[1]["word_id"], "meaning_id": pairs[2]["meaning_id"]}
    snapshot = success(action(client, 1, "answer", code=code, round=1, pair=wrong))["room"]
    assert snapshot["question"]["feedback"] == "wrong" and snapshot["players"][0]["combo"] == 0
    detail(action(client, 1, "answer", code=code, round=1, pair=pair_payload(pairs[1])), 429, "rate_limited")
    clock[0] += timedelta(seconds=1)
    # Each player deals 25+25+30+35 damage to the other. Player 1 lands more damage on player 3.
    for _ in range(3):
        pair = playing_question(sessions, code).answer_key["battle"]["pairs"][0]
        success(action(client, 1, "answer", code=code, round=1, pair=pair_payload(pair)))
    for i in range(4):
        if i == 1:
            clock[0] += timedelta(milliseconds=5001)
        pair = playing_question(sessions, code).answer_key["battle"]["pairs"][0]
        response = success(action(client, 2, "answer", code=code, round=1, pair=pair_payload(pair)))
    assert [p["hp"] for p in response["room"]["players"]] == [35, 35, 0]
    detail(action(client, 3, "answer", code=code, round=1, pair=pair_payload(pair)), 409, "not_your_turn")
    clock[0] = rooms.utc(row.deadline_at) + rooms.REVEAL
    final = success(read(client, 1, code))
    assert final["finish_reason"] == "timeout" and final["winner"] == 1
    assert [p["damage"] for p in final["players"]] == [230, 150, 0]


def test_battle_disconnect_keeps_eliminated_players_out_and_finishes(game, monkeypatch):
    client, sessions, clock = game
    monkeypatch.setitem(rooms.room_phase_b.CONFIG["battle"], "initialHp", 45)
    monkeypatch.setattr(rooms.settings, "room_disconnect_seconds", 10)
    code = start_with_three(client, game="battle", seconds=30)
    row = playing_question(sessions, code)
    clock[0] = rooms.utc(row.starts_at)
    for user in (1, 2):
        pair = playing_question(sessions, code).answer_key["battle"]["pairs"][0]
        success(action(client, user, "answer", code=code, round=1, pair=pair_payload(pair)))
    clock[0] += timedelta(seconds=5)
    assert success(read(client, 3, code))["players"][2]["hp"] == 0
    success(read(client, 1, code))
    clock[0] += timedelta(seconds=5)
    final = success(read(client, 1, code))
    assert final["winner"] == 1 and final["finish_reason"] == "forfeit"
    assert final["players"][1]["left"]


def test_battle_exact_health_damage_tie_and_round_exports(game):
    client, sessions, clock = game
    code = start(client, game="battle", seconds=15)
    row = playing_question(sessions, code)
    clock[0] = rooms.utc(row.starts_at)
    for user, pair in enumerate(row.answer_key["battle"]["pairs"][:2], 1):
        success(action(client, user, "answer", code=code, round=1, pair=pair_payload(pair)))
    before = success(client.get("/api/auth/me/export", headers=auth(1)))["minigame_rooms"]["answers"]
    assert before[0]["submission"] is None and before[0]["score"] is None
    clock[0] = rooms.utc(row.deadline_at) + rooms.REVEAL
    finished = success(read(client, 1, code))
    assert finished["winner"] is None
    assert [(player["rank"], player["hp"], player["damage"]) for player in finished["players"]] == [(1, 125, 25), (1, 125, 25)]
    after = success(client.get("/api/auth/me/export", headers=auth(1)))["minigame_rooms"]["answers"]
    assert len(after) == 1 and after[0]["submission"]["events"][0]["score"] == 100
    assert client.delete("/api/auth/me", headers=auth(1)).status_code == 204
    with sessions() as db:
        stored = db.get(Round, row.id)
        assert set(stored.answer_key["battle"]["fighters"]) == {"2"}


@pytest.mark.parametrize("game_name", ["wordsearch", "battle"])
def test_phase_b_rejects_empty_level(game, game_name):
    client, sessions, _ = game
    with sessions.begin() as db:
        db.get(User, 1).current_jlpt_level = "N2"
    detail(action(client, 1, "create", game=game_name, level="N2"), 409, "level_unavailable")


@pytest.mark.parametrize("game_name", ["memory", "missing", "workshop"])
def test_phase_a_rejects_empty_level(game, game_name):
    client, sessions, _ = game
    with sessions.begin() as db:
        db.get(User, 1).current_jlpt_level = "N2"
    detail(action(client, 1, "create", game=game_name, level="N2"), 409, "level_unavailable")


def test_memory_preview_locks_input_eliminates_and_resumes(game):
    client, sessions, clock = game
    code = create(client, game="memory", mode="katakana", difficulty="hard", rounds=2, seconds=5)
    for user in (2, 3):
        success(action(client, user, "join", code=code))
    ready(client, code, 1, 2, 3)
    assert success(action(client, 1, "start", code=code))["room"]["question"] is None
    first = playing_question(sessions, code)
    first_sequence = first.answer_key["sequence"]
    assert len(first_sequence) == 2
    clock[0] = rooms.preview_start(first)
    showing = success(read(client, 2, code))
    assert showing["phase"] == "showing" and showing["question"]["sequence"] == first_sequence
    with client.websocket_connect(f"{PREFIX}/{code}/live") as socket:
        socket.send_text(token(2))
        assert socket.receive_json()["question"]["sequence"] == first_sequence
    detail(action(client, 1, "answer", code=code, round=1, sequence=first_sequence), 409, "round_closed")
    clock[0] = rooms.utc(first.starts_at)
    question = success(read(client, 2, code, since=showing["version"], wait=1))
    assert question["phase"] == "question" and question["version"] > showing["version"]
    assert not {"sequence", "solution"} & question["question"].keys()
    with client.websocket_connect(f"{PREFIX}/{code}/live") as socket:
        socket.send_text(token(2))
        assert "sequence" not in socket.receive_json()["question"]
    key = str(uuid4())
    for user in (1, 2):
        answer = success(action(client, user, "answer", key if user == 1 else None, code=code, round=1,
                                sequence=first_sequence))["room"]
        assert answer["question"]["attempts"] == 1 and answer["players"][user - 1]["score"] == 0
    success(action(client, 1, "answer", key, code=code, round=1, sequence=first_sequence))
    detail(action(client, 1, "answer", code=code, round=1, sequence=first_sequence), 409, "already_answered")
    # The third player misses the deadline and can still watch after reconnecting.
    clock[0] = rooms.utc(first.deadline_at)
    detail(action(client, 3, "answer", code=code, round=1, sequence=first_sequence), 409, "round_closed")
    reveal = success(read(client, 3, code))
    assert reveal["question"]["eliminated"] and reveal["question"]["solution"] == " ".join(first_sequence)
    second = playing_question(sessions, code, 2)
    assert second.answer_key["sequence"][:2] == first_sequence
    clock[0] = rooms.preview_start(second)
    assert "sequence" not in success(read(client, 3, code))["question"]
    assert success(read(client, 1, code))["question"]["sequence"] == second.answer_key["sequence"]
    clock[0] = rooms.utc(second.starts_at)
    detail(action(client, 3, "answer", code=code, round=2, sequence=second.answer_key["sequence"]), 409, "not_your_turn")
    success(action(client, 2, "answer", code=code, round=2, sequence=second.answer_key["sequence"]))
    clock[0] += timedelta(milliseconds=1)
    success(action(client, 1, "answer", code=code, round=2, sequence=second.answer_key["sequence"]))
    clock[0] = rooms.utc(second.deadline_at) + rooms.REVEAL
    final = success(read(client, 1, code))
    assert final["winner"] == 2
    assert [(player["rank"], player["score"]) for player in final["players"]] == [(2, 130), (1, 130), (3, 0)]


def test_memory_exact_tie_and_disconnect(game, monkeypatch):
    client, sessions, clock = game
    monkeypatch.setattr(rooms.settings, "room_disconnect_seconds", 12)
    code = create(client, game="memory", difficulty="easy", rounds=1, seconds=10)
    for user in (3, 2):
        success(action(client, user, "join", code=code))
    ready(client, code, 1, 2, 3)
    success(action(client, 1, "start", code=code))
    row = playing_question(sessions, code)
    clock[0] = rooms.utc(row.starts_at) + timedelta(seconds=2)
    for user in (1, 2):
        success(action(client, user, "answer", code=code, round=1, sequence=row.answer_key["sequence"]))
    clock[0] += timedelta(seconds=8)
    reveal = success(read(client, 1, code))
    assert reveal["players"][1]["left"]  # User 3 joined second.
    success(read(client, 2, code))
    clock[0] += rooms.REVEAL
    result = success(read(client, 1, code))
    assert result["winner"] is None
    assert [player["rank"] for player in result["players"]] == [1, 3, 1]


def test_memory_wrong_submission_ends_match_with_one_survivor_and_keeps_future_sequence_private(game):
    client, sessions, clock = game
    code = start(client, game="memory", rounds=3, seconds=5)
    row = playing_question(sessions, code)
    expected = row.answer_key["sequence"]
    wrong = [next(kana for kana in row.public["memory_grid"] if kana != expected[0]), expected[1]]
    clock[0] = rooms.utc(row.starts_at)
    receipt = success(action(client, 2, "answer", code=code, round=1, sequence=wrong))["room"]
    assert not receipt["question"]["eliminated"]
    success(action(client, 1, "answer", code=code, round=1, sequence=expected))
    clock[0] = rooms.utc(row.deadline_at) + rooms.REVEAL
    finished = success(read(client, 2, code))
    assert finished["phase"] == "finished" and finished["winner"] == 1
    assert [result["number"] for result in finished["results"]] == [1]
    assert [player["score"] for player in finished["players"]] == [40, 0]
    assert finished["question"] is None


def test_missing_stroke_hides_index_uses_server_time_and_caps_submission(game):
    client, sessions, clock = game
    code = start(client, game="missing", rounds=1, difficulty="hard", seconds=20)
    row = playing_question(sessions, code)
    index = row.answer_key["correct"]
    clock[0] = rooms.utc(row.starts_at) + timedelta(milliseconds=80)
    preview = success(read(client, 1, code))["question"]
    assert preview["prompt"] == "" and not {"correct", "solution", "first_correct"} & preview.keys()
    assert len(preview["stroke"]["choices"]) == 4 and preview["stroke"]["paths"]
    assert success(action(client, 1, "answer", code=code, round=1, option=index))["room"]["players"][0]["score"] == 0
    detail(action(client, 1, "answer", code=code, round=1, option=index), 409, "already_answered")
    clock[0] = rooms.utc(row.starts_at) + timedelta(seconds=15)
    success(action(client, 2, "answer", code=code, round=1, option=index))
    clock[0] = rooms.utc(row.deadline_at)
    detail(action(client, 2, "answer", code=code, round=1, option=index), 409, "round_closed")
    reveal = success(read(client, 2, code))
    assert reveal["question"]["correct"] == index and reveal["question"]["first_correct"] == 1
    assert [player["score"] for player in reveal["players"]] == [199, 30]


def test_workshop_simultaneous_placement_attempts_recipes_and_privacy(game):
    client, sessions, clock = game
    code = start(client, game="workshop", rounds=1, seconds=5)
    row = playing_question(sessions, code)
    clock[0] = rooms.utc(row.starts_at)
    cards = row.public["cards"]
    selected = []
    for char in row.answer_key["solution"]:
        selected.append(next(index for index, tile in enumerate(cards) if tile == char and index not in selected))
    wrong = [*selected[:-1], next(index for index in range(len(cards)) if index not in selected)]
    detail(action(client, 1, "answer", code=code, round=1, cards=[selected[0]] * len(selected)), 422, "invalid_answer")
    key = str(uuid4())
    for request_id in (key, key):
        response = success(action(client, 1, "answer", request_id, code=code, round=1, cards=wrong))
        assert response["room"]["question"]["attempts"] == 1
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda user: action(client, user, "answer", code=code, round=1, cards=selected), (1, 2)))
    for response in responses:
        question = success(response)["room"]["question"]
        assert not {"correct", "solution", "recipe", "first_correct"} & question.keys()
    success(action(client, 1, "answer", code=code, round=1, cards=wrong))
    detail(action(client, 1, "answer", code=code, round=1, cards=selected), 409, "already_answered")
    export = success(client.get("/api/auth/me/export", headers=auth(1)))["minigame_rooms"]["answers"]
    assert export[0]["submission"] is None
    clock[0] = rooms.utc(row.deadline_at)
    detail(action(client, 2, "answer", code=code, round=1, cards=selected), 409, "round_closed")
    reveal = success(read(client, 2, code))
    assert reveal["question"]["solution"] == row.answer_key["solution"]
    first = reveal["question"]["first_correct"]
    with sessions() as db:
        winner = next(answer for answer in rooms.round_answers(db, row.id) if answer.submission["correct_order"] == 1)
        assert first == winner.user_id
    assert reveal["players"][first - 1]["score"] > reveal["players"][2 - first]["score"]
    clock[0] += rooms.REVEAL
    final = success(read(client, 1, code))
    assert final["recipes"] == [row.answer_key["recipe"]]
    export = success(client.get("/api/auth/me/export", headers=auth(1)))["minigame_rooms"]["answers"]
    assert export[0]["submission"]["recipe"] == final["recipes"][0]
    with sessions() as db:
        assert db.query(MinigameRewardRound).count() == db.query(PointTransaction).count() == 0
    assert client.delete("/api/auth/me", headers=auth(1)).status_code == 204
    with sessions() as db:
        assert db.query(Answer).filter_by(user_id=1).count() == 0


def test_lobby_membership_permissions_readiness_and_codes(game, monkeypatch):
    client, _, _ = game
    key = str(uuid4())
    first = success(action(client, 1, "create", key, level="N4"))
    code = first["code"]
    assert len(code) == 6 and all(char in rooms.legacy.ALPHABET for char in code)
    assert success(action(client, 1, "create", key, level="N4"))["code"] == code
    detail(action(client, 1, "create", key, level="N5"), 409, "request_conflict")
    detail(action(client, 1, "create"), 409, "active_room")
    detail(action(client, 2, "create", level="N4"), 409, "level_locked")
    detail(read(client, 3, code), 404, "room_missing")
    detail(action(client, 1, "start", code=code), 409, "need_players")
    joined = success(action(client, 2, "join", code=code))
    assert joined["warning"] == "level_above_profile"
    assert joined["room"]["version"] > first["room"]["version"]
    assert joined["room"]["players"][0]["name"] == "room1"
    assert joined["room"]["players"][0]["avatar"]["code"] == "sakura"
    assert "@example.test" not in str(joined)
    detail(action(client, 2, "start", code=code), 403, "host_only")
    detail(action(client, 1, "start", code=code), 409, "not_ready")
    success(action(client, 3, "join", code=code))
    success(action(client, 1, "kick", code=code, seat=3))
    detail(action(client, 3, "join", code=code), 403, "room_missing")
    success(action(client, 1, "leave", code=code))
    assert success(read(client, 2, code))["host"] == 2
    assert success(client.get(f"{PREFIX}/active", headers=auth(2)))["code"] == code
    success(action(client, 2, "close", code=code))
    assert success(client.get(f"{PREFIX}/active", headers=auth(2)))["code"] is None
    values = iter(code + "ABCDEF")
    monkeypatch.setattr(rooms, "choice", lambda _: next(values))
    assert create(client, 4) == "ABCDEF"


def test_answer_race_timing_ties_review_badges_and_wallet_isolation(game):
    client, sessions, clock = game
    code = create(client, rounds=2, seconds=5)
    success(action(client, 2, "join", code=code))
    success(action(client, 3, "join", code=code))
    ready(client, code, 1, 2, 3)
    countdown = success(action(client, 1, "start", code=code))["room"]
    assert "score_version" not in countdown["settings"]
    first = playing_question(sessions, code)
    correct = first.answer_key["correct"]
    assert countdown["phase"] == "countdown" and countdown["question"] is None
    detail(action(client, 1, "answer", code=code, round=1, option=correct), 409, "round_closed")
    assert action(client, 1, "answer", code=code, round=1, option=correct, score=500).status_code == 422
    clock[0] = rooms.utc(first.starts_at)
    public = success(read(client, 2, code))
    assert "correct" not in public["question"] and "answer_key" not in str(public)
    assert public["version"] > countdown["version"]
    key = str(uuid4())
    assert success(action(client, 2, "answer", key, code=code, round=1, option=correct))["room"]["players"][1]["score"] == 0
    detail(action(client, 2, "answer", code=code, round=1, option=correct), 409, "already_answered")
    assert success(action(client, 2, "answer", key, code=code, round=1, option=correct))["code"] == code
    clock[0] = rooms.utc(first.deadline_at) + timedelta(milliseconds=100)
    success(action(client, 1, "answer", code=code, round=1, option=correct))
    clock[0] = rooms.utc(first.deadline_at) + timedelta(milliseconds=150)
    detail(action(client, 3, "answer", code=code, round=1, option=correct), 409, "round_closed")
    reveal = success(read(client, 3, code))
    assert reveal["phase"] == "reveal" and reveal["question"]["correct"] == correct
    assert [row["score"] for row in reveal["players"]] == [90, 205, 0]
    second = playing_question(sessions, code, 2)
    clock[0] = rooms.utc(second.starts_at)
    success(action(client, 1, "answer", code=code, round=2, option=(second.answer_key["correct"] + 1) % 4))
    clock[0] = rooms.utc(second.deadline_at) + timedelta(seconds=5)
    final = success(read(client, 1, code))
    assert final["phase"] == "finished" and len(final["results"]) == 2
    assert [p["rank"] for p in final["players"]] == [2, 1, 3]
    with sessions.begin() as db:
        assert db.query(MinigameRewardRound).count() == db.query(PointTransaction).count() == 0
        assert db.get(User, 1).exercise_points == 0
        assert db.query(MinigameLearningEvent).filter_by(user_id=1, action="wrong").count() == 1
        assert progress(db, 1, {"minigame"})["minigame"] == 0
        db.add(MinigameLearningEvent(user_id=1, event_key="review", game="review", source_type="kanji",
                                     source_id=second.public["prompt"], action="reviewed", answer="", created_at=clock[0]))
    with sessions() as db:
        assert progress(db, 1, {"minigame"})["minigame"] == 1
    success(action(client, 1, "rematch", code=code))
    ready(client, code, 1, 2, 3)
    rematch = success(action(client, 1, "start", code=code))["room"]
    assert rematch["match"] == 2
    second_match_start = rooms.utc(playing_question(sessions, code).starts_at)
    clock[0] = second_match_start
    detail(action(client, 1, "answer", code=code, match=1, round=1, option=0), 409, "round_closed")
    clock[0] += timedelta(seconds=30)
    assert [p["rank"] for p in success(read(client, 1, code))["players"]] == [1, 1, 1]
    with sessions() as db:
        assert db.query(Result).count() == 6


def test_preexisting_room_uses_previous_points(game):
    client, sessions, clock = game
    code = start(client, rounds=1, seconds=5)
    with sessions.begin() as db:
        room = db.get(Room, code)
        room.settings = {key: value for key, value in room.settings.items() if key != "score_version"}
    row = playing_question(sessions, code)
    clock[0] = rooms.utc(row.starts_at)
    success(action(client, 1, "answer", code=code, round=1, option=row.answer_key["correct"]))
    clock[0] = rooms.utc(row.deadline_at) + timedelta(milliseconds=150)
    snapshot = success(read(client, 1, code))
    assert snapshot["players"][0]["score"] == 150


def test_cipher_limits_attempts_without_grading_feedback_or_export_leaks(game):
    client, sessions, clock = game
    code = start(client, game="cipher", rounds=1)
    row = playing_question(sessions, code)
    clock[0] = rooms.utc(row.starts_at)
    text = row.answer_key["solution"]
    for user, attempts in [(1, [text, "あ", "い"]), (2, ["あ", "い", text])]:
        for count, attempt in enumerate(attempts, 1):
            question = success(action(client, user, "answer", code=code, round=1, text=attempt))["room"]["question"]
            assert question["attempts"] == count
            assert "solution" not in question and "correct" not in question
        detail(action(client, user, "answer", code=code, round=1, text=text), 409, "already_answered")
    archive = client.get("/api/auth/me/export/download", headers=auth(1), params={"format": "zip"})
    assert archive.status_code == 200, archive.text
    with ZipFile(io.BytesIO(archive.content)) as file:
        tables = json.loads(file.read("data.json"))["tables"]
        assert "minigame_room_rounds" not in tables
        owned = tables["minigame_room_answers"]
        assert len(owned) == 1 and owned[0]["user_id"] == 1
        assert all(owned[0][key] is None for key in ("correct", "score", "submission", "received_at"))
    clock[0] = rooms.utc(row.deadline_at) + timedelta(milliseconds=150)
    reveal = success(read(client, 1, code))
    assert reveal["question"]["solution"] == text
    assert [player["score"] for player in reveal["players"]] == [len(text) * 40 + 55, len(text) * 40 + 40]
    assert success(client.get("/api/auth/me/export", headers=auth(1)))["minigame_rooms"]["answers"][0]["correct"] is True
    assert client.delete("/api/auth/me", headers=auth(1)).status_code == 204
    with sessions() as db:
        assert db.get(User, 1) is None
        assert db.query(Answer).filter_by(user_id=1).count() == 0
        assert db.query(Answer).filter_by(user_id=2).count() == 1
    assert client.delete("/api/auth/me", headers=auth(2)).status_code == 204
    with sessions() as db:
        assert db.get(Room, code) is None
        assert db.query(Round).count() == 0


def test_shiritori_turns_forfeit_and_dictionary_rules(game):
    client, sessions, clock = game
    code = start(client, game="shiritori", rounds=2, seconds=5)
    row = playing_question(sessions, code)
    clock[0] = rooms.utc(row.starts_at)
    detail(action(client, 2, "answer", code=code, round=1, text="ねこ"), 409, "not_your_turn")
    with sessions() as db:
        word = get_lexicon(db).continuations("N5", row.public["required"], set(row.answer_key["used"]), safe=True)[0]
        assert last_kana("コーヒー") == "い"
        assert last_kana("きゃ") == "や"
        assert rooms.room_rules.room_shiritori_error("きゃ", "N5", "N5", "き", False) is None
        assert rooms.room_rules.room_shiritori_error("みかん", "N5", "N5", "み", False) == "ends_n"
        assert rooms.room_rules.room_shiritori_error("ねこ", "N5", "N5", "ね", True) == "already_used"
    reveal = success(action(client, 1, "answer", code=code, round=1, text=word.reading))["room"]
    assert reveal["phase"] == "reveal" and reveal["question"]["played"] == word.word
    assert reveal["players"][0]["score"] == 100
    second = playing_question(sessions, code, 2)
    clock[0] = rooms.utc(second.starts_at)
    assert success(read(client, 2, code))["question"]["turn_seat"] == 2
    final = success(action(client, 2, "answer", code=code, round=2, text="unknown"))["room"]
    assert final["finish_reason"] == "invalid_word" and final["winner"] == 1


def test_shiritori_points_follow_each_players_chain(game, monkeypatch):
    client, sessions, clock = game
    # Pin legal continuations to exercise four turns without relying on random openers.
    words = iter(("ねこ", "こども", "もり", "りす", "すし"))

    def next_word():
        reading = next(words)
        return SimpleNamespace(id=reading, word=reading, reading=reading, level="N5")

    opener = next_word()
    monkeypatch.setattr(room_games, "shiritori_openers", lambda *_: [opener])
    monkeypatch.setattr(room_games, "get_lexicon", lambda _: SimpleNamespace(resolve=lambda answer: [next_word()]))
    code = start(client, game="shiritori", rounds=2, seconds=5)
    for number in range(1, 5):
        row = playing_question(sessions, code, number)
        clock[0] = rooms.utc(row.starts_at)
        snapshot = success(action(client, row.public["turn_seat"], "answer", code=code, round=number, text="あ"))["room"]
    assert [player["score"] for player in snapshot["players"]] == [210, 210]


def test_rate_limits_are_independent_per_account_and_address(game, monkeypatch):
    client, sessions, clock = game
    monkeypatch.setattr(rooms, "USER_FAILURES", 2)
    monkeypatch.setattr(rooms, "IP_FAILURES", 3)
    for code in ("ZZZZZZ", "YYYYYY"):
        detail(action(client, 1, "join", code=code), 404, "room_missing")
    detail(action(client, 1, "join", code="AAAAAA"), 429, "join_rate_limited")
    detail(action(client, 2, "join", code="AAAAAA"), 404, "room_missing")
    detail(action(client, 3, "join", code="AAAAAA"), 429, "join_rate_limited")
    with sessions() as db:
        assert rooms.write(db, 3, str(uuid4()), {"kind": "join", "code": "AAAAAA"}, "different")["status"] == 404
    with sessions.begin() as db:
        for _ in range(rooms.legacy.MAX_ACTIONS):
            key = str(uuid4())
            db.add(rooms.Action(user_id=5, request_id=key, command={}, result={}, created_at=clock[0]))
    detail(action(client, 5, "create"), 429, "rate_limited")


def test_snapshot_avatar_is_frozen_and_commands_have_payload_limits(game, tmp_path, monkeypatch):
    client, sessions, _ = game
    monkeypatch.setattr(rooms.settings, "avatar_media_dir", tmp_path)
    key = "1" * 32
    Image.new("RGB", (256, 256), "#4ab870").save(tmp_path / f"{key}.webp")
    with sessions.begin() as db:
        user = db.get(User, 1)
        user.avatar_type, user.avatar_upload_key = "upload", key
    detail(action(client, 1, "create", filler="a" * 8192), 413, "invalid_answer")
    code = create(client)
    with sessions.begin() as db:
        user = db.get(User, 1)
        user.username, user.avatar_upload_key = "changed", None
    player = success(action(client, 2, "join", code=code))["room"]["players"][0]
    assert player["name"] == "room1"
    assert set(player["avatar"]) == {"type", "image"}
    with Image.open(io.BytesIO(b64decode(player["avatar"]["image"]))) as thumbnail:
        assert thumbnail.size == (40, 40)


def test_parallel_rooms_serialize_unique_answers_and_capacity(game):
    client, sessions, clock = game
    codes = [create(client, p, rounds=1, max_players=2) for p in (1, 2, 3)]
    pairs = [(4, codes[0]), (5, codes[1]), (6, codes[2]), (7, codes[0]), (8, codes[1]), (9, codes[2])]
    with ThreadPoolExecutor(max_workers=6) as pool:
        requests = list(pool.map(lambda pair: (pair, action(client, pair[0], "join", code=pair[1])), pairs))
    assert sorted(result.status_code for _, result in requests) == [200] * 3 + [409] * 3
    for host, code in enumerate(codes, 1):
        guest = next(user for (user, room), result in requests if room == code and result.status_code == 200)
        ready(client, code, host, guest)
        success(action(client, host, "start", code=code))
    clock[0] += rooms.COUNTDOWN
    with ThreadPoolExecutor(max_workers=6) as pool:
        results = list(pool.map(lambda pair: action(client, pair[0], "answer", code=pair[1], round=1, option=0),
                                list(enumerate(codes, 1)) * 2))
    assert sorted(result.status_code for result in results) == [200] * 3 + [409] * 3
    with sessions() as db:
        assert db.query(Player).count() == 6 and db.query(Answer).count() == 3


def test_websocket_long_poll_reconnect_expiry_and_transfer(game, monkeypatch):
    client, sessions, clock = game
    code = create(client)
    path = f"{PREFIX}/{code}/live"
    for credential in ("bad", token(2)):
        with client.websocket_connect(path) as socket:
            socket.send_text(credential)
            with pytest.raises(WebSocketDisconnect) as error:
                socket.receive_json()
            assert error.value.code == 1008
    with client.websocket_connect(path) as socket:
        socket.send_text(token(1))
        first = socket.receive_json()
        with ThreadPoolExecutor() as pool:
            waiting = pool.submit(read, client, 1, code, since=first["version"], wait=3)
            joined = success(action(client, 2, "join", code=code))["room"]
            assert socket.receive_json()["version"] == joined["version"]
            assert success(waiting.result(timeout=4))["version"] == joined["version"]
    with client.websocket_connect(path) as socket:
        socket.send_text(token(1))
        assert socket.receive_json()["version"] == joined["version"]
        socket.send_json({"kind": "close"})
        with pytest.raises(WebSocketDisconnect):
            socket.receive_json()
    assert rooms.sweep(sessions) == []
    clock[0] += timedelta(seconds=110)
    success(read(client, 2, code))
    clock[0] += timedelta(seconds=11)
    assert rooms.sweep(sessions) == [code]
    assert success(read(client, 2, code))["host"] == 2
    detail(read(client, 1, code), 404, "room_missing")
    clock[0] += timedelta(seconds=rooms.settings.room_idle_seconds)
    assert rooms.sweep(sessions) == [code]


def test_websocket_limits_connections_per_user(game):
    client, _, _ = game
    code = create(client)
    path = f"{PREFIX}/{code}/live"
    with ExitStack() as exits:
        for _ in range(3):
            socket = exits.enter_context(client.websocket_connect(path))
            socket.send_text(token(1))
            assert socket.receive_json()["code"] == code
        with client.websocket_connect(path) as socket:
            socket.send_text(token(1))
            with pytest.raises(WebSocketDisconnect) as failure:
                socket.receive_json()
            assert failure.value.code == 1013


def test_shiritori_turn_timeout_is_persisted_across_application_restart(game):
    client, sessions, clock = game
    code = start(client, game="shiritori", seconds=5)
    row = playing_question(sessions, code)
    clock[0] = rooms.utc(row.deadline_at) + timedelta(milliseconds=150)
    assert code in rooms.sweep(sessions)
    restarted = FastAPI()
    restarted.include_router(router, prefix="/api")
    restarted.dependency_overrides[room_sessions] = lambda: sessions
    restarted.dependency_overrides[get_db] = client.app.dependency_overrides[get_db]
    with TestClient(restarted) as next_client:
        final = success(read(next_client, 2, code))
        assert final["finish_reason"] == "timeout" and final["winner"] == 2
        assert {player["seat"]: player["rank"] for player in final["players"]} == {1: 2, 2: 1}


def test_migrations_upgrade_twice_and_keep_existing_rows(game):
    client, _, clock = game
    engine = create_engine("sqlite://")
    User.__table__.create(engine)
    directory = Path(__file__).resolve().parents[1] / "alembic/versions"
    with engine.begin() as conn, Operations.context(MigrationContext.configure(conn)):
        for path in (directory / "0042_minigame_rooms.py", directory / "0043_room_matches.py"):
            spec = importlib.util.spec_from_file_location("room_migration", path)
            migration = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(migration)
            migration.upgrade()
            if migration.revision == "0042":
                conn.exec_driver_sql("INSERT INTO minigame_rooms(code, created_at, questions) VALUES ('ABCDEFGH', '2026-12-05', '[]')")
            migration.upgrade()
        assert inspect(conn).has_table("minigame_room_answers")
        code, game_name = conn.execute(select(Room.code, Room.game)).one()
        assert (code, game_name) == ("ABCDEFGH", None)
    engine.dispose()
    _, sessions, _ = game
    with sessions.begin() as db:
        db.add(Room(code="ABCDEFGH", created_at=clock[0], questions=[]))
        db.flush()
        db.add(Player(room_code="ABCDEFGH", user_id=1, seat=1, joined_at=clock[0], answers={}))
    assert success(read(client, 1, "ABCDEFGH"))["phase"] == "lobby"
    success(action(client, 1, "leave", code="ABCDEFGH"))
