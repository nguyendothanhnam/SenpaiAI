import importlib.util
import sys
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from pathlib import Path
from random import Random
from types import SimpleNamespace
from uuid import uuid4

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.api import auth, minigame_learning, minigame_rewards, shiritori as routes
from app.core.auth import create_access_token
from app.core.database import Base, get_db
from app.models import database as m
from app.services import minigame_rewards as rewards, shiritori_matches as game, shiritori_model_check as model
from app.services.shiritori_lexicon import Lexicon, build, vocabulary_words


@pytest.fixture
def env(tmp_path, monkeypatch):
    engine = sa.create_engine(f"sqlite:///{tmp_path / 'shiritori.sqlite'}")

    @sa.event.listens_for(engine, "connect")
    def sqlite_extensions(connection, _record):
        connection.create_function("char_length", 1, len)
        connection.execute("PRAGMA foreign_keys=ON")

    Base.metadata.create_all(engine)
    sessions = sessionmaker(bind=engine)
    with sessions.begin() as db:
        db.add_all(m.User(id=key, username=f"learner{key}", email=f"learner{key}@example.com",
                         hashed_password="unused", current_jlpt_level="N5") for key in (1, 2))
        samples = (
            ("林檎", "りんご"), ("ごみ", "ごみ"), ("水", "みず"), ("図星", "ずぼし"),
            ("滴", "しずく"), ("車", "くるま"), ("ご飯", "ごはん"),
        )
        db.add_all(m.Vocabulary(japanese_word=word, reading=reading, jlpt_level="N5", meaning="Nghĩa")
                   for word, reading in samples)
        db.add(m.Vocabulary(japanese_word="生物", reading="せいぶつ", jlpt_level="N3", meaning="Sinh vật",
                            source="openjlpt", source_metadata={"other_readings": ["なまもの"]}))
    with sessions() as db:
        bank = Lexicon(entry for row in db.scalars(sa.select(m.Vocabulary)) for entry in vocabulary_words(row))
    bank.openers["N5"] = bank.resolve("林檎")
    now = [datetime(2026, 12, 1, 10, tzinfo=timezone.utc)]
    monkeypatch.setattr(game, "now_utc", lambda: now[0])
    monkeypatch.setattr(rewards, "now_utc", lambda: now[0])
    monkeypatch.setattr(game, "random", Random(13))
    monkeypatch.setattr(routes, "get_lexicon", lambda _: bank)
    monkeypatch.setattr(game.settings, "shiritori_enabled", True)
    monkeypatch.setattr(game.settings, "shiritori_practice_ai_enabled", False)

    def test_db():
        with sessions() as db:
            yield db

    app = FastAPI()
    for router in (routes.router, auth.router, minigame_rewards.router, minigame_learning.router):
        app.include_router(router)
    app.dependency_overrides[get_db] = test_db
    headers = [{"Authorization": f"Bearer {create_access_token({'sub': f'learner{key}@example.com'})}"}
               for key in (1, 2)]
    with TestClient(app) as client:
        yield client, sessions, headers, now
    engine.dispose()


def request(**values):
    return {"request_id": str(uuid4()), **values}


def start(client, headers, mode="rewarded", difficulty="hard", **extra):
    body = request(level="N5", difficulty=difficulty, mode=mode) | extra
    response = client.post("/shiritori/matches", headers=headers, json=body)
    assert response.status_code == 200, response.text
    return response.json()


def match_path(match):
    return "/shiritori/matches/" + match["id"]


def play(client, headers, path, turn, word, **extra):
    response = client.post(path + "/turns", headers=headers, json=request(turn=turn, word=word, **extra))
    assert response.status_code == 200, response.text
    return response.json()


def finish_chain(client, headers, path, clock):
    turn = play(client, headers, path, 1, "gomi")
    assert turn["match"]["phase"] == "thinking"
    assert len(turn["match"]["moves"]) == 2
    assert play(client, headers, path, 2, "図星")["action"]["code"] == "ai_thinking"
    clock[0] += timedelta(seconds=1)
    resumed = client.get(path, headers=headers).json()
    assert len(resumed["moves"]) == 3 and resumed["required_kana"] == "ず"
    assert play(client, headers, path, 2, "図星")["action"]["accepted"]
    clock[0] += timedelta(seconds=1)
    return play(client, headers, path, 3, "クルマ")["match"]


def test_server_reward_cap_receipt_and_practice(env, monkeypatch):
    client, sessions, (owner, other), clock = env
    monkeypatch.setattr(game.settings, "minigame_daily_coin_cap", 4)
    first = start(client, owner)
    assert client.get(match_path(first), headers=other).status_code == 404
    result = finish_chain(client, owner, match_path(first), clock)
    assert result["outcome"] == "ai_no_word" and result["longest_chain"] == 6
    assert result["reward"]["coins"] == 4 and result["reward"]["status"] == "capped"
    assert result["reward"]["valid_turns"] == 3 and result["reward"]["receipt"] == first["id"]
    assert client.get("/minigames/rewards", headers=owner).json()["remaining_today"] == 0
    posted = client.post(f"/minigames/rewards/rounds/{first['id']}/finish", headers=owner,
                         json={"correct": 500, "mistakes": 0, "elapsed_ms": 100000, "reason": "completed"})
    assert posted.status_code == 404
    second = start(client, owner)
    capped = finish_chain(client, owner, match_path(second), clock)
    assert capped["reward"]["status"] == "daily_cap" and capped["reward"]["coins"] == 0
    practice = start(client, other, mode="practice", difficulty="normal")
    assert finish_chain(client, other, match_path(practice), clock)["reward"] is None
    with sessions() as db:
        assert db.query(m.PointTransaction).count() == 1
        assert db.query(m.MinigameRewardRound).count() == 2


def test_duplicate_request_and_fresh_turn_are_serialized(env):
    client, sessions, (owner, _), _ = env
    nonce = str(uuid4())
    match = start(client, owner, request_id=nonce)
    assert start(client, owner, request_id=nonce)["id"] == match["id"]
    conflict = client.post("/shiritori/matches", headers=owner, json=request(level="N5", difficulty="hard", mode="rewarded"))
    assert conflict.status_code == 409
    path = match_path(match)
    body = request(turn=1, word="ごみ")
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda _: client.post(path + "/turns", headers=owner, json=body), range(2)))
    assert all(response.status_code == 200 for response in responses)
    assert sorted(response.json()["replayed"] for response in responses) == [False, True]
    assert play(client, owner, path, 1, "ごみ")["action"]["code"] == "turn_mismatch"
    assert client.post(path + "/turns", headers=owner, json=body | {"word": "ご飯"}).status_code == 409
    with sessions() as db:
        assert db.query(m.ShiritoriAction).count() == 2
        assert len(db.get(m.ShiritoriMatch, match["id"]).state["moves"]) == 3


def test_level_unknown_review_hint_limits_and_clock(env):
    client, sessions, (owner, other), clock = env
    catalog = client.get("/shiritori/catalog", headers=owner).json()
    assert [entry["unlocked"] for entry in catalog["levels"]] == [True, False, False, False, False]
    locked = client.post("/shiritori/matches", headers=owner, json=request(level="N4", difficulty="hard", mode="practice"))
    assert locked.status_code == 422
    match = start(client, owner)
    path = match_path(match)
    assert client.get("/shiritori/matches/active", headers=owner).json()["match"]["id"] == match["id"]
    assert play(client, owner, path, 1, "水")["action"]["code"] == "wrong_initial"
    ambiguous = play(client, owner, path, 1, "生物")["action"]
    assert ambiguous["code"] == "ambiguous_word"
    chosen = play(client, owner, path, 1, "生物", choice_id=ambiguous["choices"][0]["id"])
    assert chosen["action"]["code"] == "level_locked"
    unknown = play(client, owner, path, 1, "ごぼう")["action"]
    assert unknown["code"] == "not_in_dictionary" and unknown["suggestions"][0]["first"] == "ご"
    assert not play(client, owner, path, 1, "ごろごろ")["action"]["suggestions"]
    pending = client.get("/minigames/review", headers=owner).json()["items"]
    assert {"水", "生物", "ごみ"} <= {item["label"] for item in pending}
    assert len(client.get("/shiritori/review/unknown", headers=owner).json()["items"]) == 2
    assert client.get("/shiritori/review/unknown", headers=other).json()["items"] == []
    for expected in ("hint", "hint", "hint_limit"):
        assert client.post(path + "/hint", headers=owner, json=request(turn=1)).json()["action"]["code"] == expected
    clock[0] = datetime.fromisoformat(match["deadline_at"])
    expired = play(client, owner, path, 1, "ごみ")
    assert expired["action"]["code"] == "turn_timeout" and expired["match"]["outcome"] == "timeout"
    assert expired["match"]["reward"] is None
    with sessions() as db:
        assert db.query(m.MinigameRewardRound).count() == 0
        production_index = build(db)
        assert len(production_index.resolve("生物")) >= 2 and production_index.coverage["N3"]["exact_entries"] > 0


def test_player_loses_with_n_and_actions_are_rate_limited(env, monkeypatch):
    client, _, (owner, _), _ = env
    path = match_path(start(client, owner))
    monkeypatch.setattr(game, "ACTIONS_PER_MINUTE", 2)
    assert play(client, owner, path, 1, "水")["action"]["code"] == "wrong_initial"
    result = play(client, owner, path, 1, "ごはん")
    assert result["match"]["outcome"] == "player_ends_n"
    assert result["match"]["reward"]["status"] == "insufficient" and result["match"]["reward"]["coins"] == 0
    limited = client.post(path + "/quit", headers=owner, json=request())
    assert limited.status_code == 429 and limited.headers["Retry-After"] == "60"


def test_practice_model_confirmation_is_bound_to_match_and_input(env, monkeypatch):
    client, sessions, (owner, other), _ = env
    monkeypatch.setattr(game.settings, "shiritori_practice_ai_enabled", True)
    monkeypatch.setattr(model, "_retry_at", 0)
    monkeypatch.setattr(model, "_cache", OrderedDict())

    async def generate(_):
        return '{"common":true,"confidence":"high","reading":"ごぼう","meaning_vi":"Ngưu bàng"}'

    monkeypatch.setattr(model, "_generate", generate)
    practice = match_path(start(client, owner, mode="practice"))
    rewarded = match_path(start(client, other))
    body = request(turn=1, word="牛蒡")
    denied = client.post(rewarded + "/check-word", headers=other, json=body)
    assert denied.status_code == 403
    checked = client.post(practice + "/check-word", headers=owner, json=body).json()
    assert checked["action"]["code"] == "model_unverified"
    assert client.post(practice + "/check-word", headers=owner, json=body).json()["replayed"]
    choice = checked["action"]["word"]["id"]
    assert play(client, other, rewarded, 1, "牛蒡", choice_id=choice)["action"]["code"] == "invalid_choice"
    assert play(client, owner, practice, 1, "牛", choice_id=choice)["action"]["code"] == "invalid_choice"
    result = play(client, owner, practice, 1, "牛蒡", choice_id=choice)
    assert result["action"]["accepted"] and result["match"]["moves"][-1]["verified"] is False
    assert result["match"]["reward"] is None
    with sessions() as db:
        assert db.query(m.MinigameRewardRound).count() == 0


def test_disabled_game_keeps_recovery_and_start_limits(env, monkeypatch):
    client, _, (owner, _), _ = env
    match = start(client, owner)
    path = match_path(match)
    monkeypatch.setattr(game.settings, "shiritori_enabled", False)
    assert client.get("/shiritori/catalog", headers=owner).json()["enabled"] is False
    assert client.post(path + "/turns", headers=owner, json=request(turn=1, word="ごみ")).status_code == 503
    assert client.get(path, headers=owner).status_code == 200
    assert client.post(path + "/quit", headers=owner, json=request()).json()["action"]["code"] == "quit"
    monkeypatch.setattr(game.settings, "shiritori_enabled", True)
    monkeypatch.setattr(game, "START_HOURLY", 1)
    limited = client.post("/shiritori/matches", headers=owner, json=request(level="N5", difficulty="hard", mode="practice"))
    assert limited.status_code == 429 and limited.headers["Retry-After"] == "3600"


def test_lookup_is_scoped_and_unavailable_during_rewarded_play(env):
    client, _, (owner, other), _ = env
    path = match_path(start(client, owner)) + "/lookup"
    assert client.get(path, headers=other, params={"word": "水"}).status_code == 404
    assert client.get(path, headers=owner, params={"word": "水"}).json() == {"items": [], "restricted": True}
    play(client, owner, path.removesuffix("/lookup"), 1, "ごはん")
    lookup = client.get(path, headers=owner, params={"word": "mizu"}).json()
    assert lookup["restricted"] is False and lookup["items"][0]["reading"] == "みず"
    practice = match_path(start(client, other, mode="practice")) + "/lookup"
    assert client.get(practice, headers=other, params={"word": "水"}).json()["items"][0]["verified"] is True


def test_export_and_delete_keep_other_player(env, monkeypatch):
    client, sessions, (owner, other), _ = env
    mine = start(client, owner)
    theirs = start(client, other)
    play(client, owner, match_path(mine), 1, "ごはん")
    client.post(match_path(theirs) + "/quit", headers=other, json=request())
    legacy = client.get("/auth/me/export", headers=owner)
    assert legacy.status_code == 200, legacy.text
    data = legacy.json()["shiritori"]
    assert [row["id"] for row in data["matches"]] == [mine["id"]]
    assert data["actions"][0]["response"]["code"] == "ends_n" and "request_key" not in data["actions"][0]
    downloaded = client.get("/auth/me/export/download", headers=owner)
    assert downloaded.status_code == 200 and mine["id"] in downloaded.text and theirs["id"] not in downloaded.text
    monkeypatch.setitem(sys.modules, "app.services.vector_db",
                        SimpleNamespace(chroma_service=SimpleNamespace(delete_user=lambda _: None)))
    deleted = client.delete("/auth/me", headers=owner)
    assert deleted.status_code == 204, deleted.text
    with sessions() as db:
        assert db.get(m.ShiritoriMatch, mine["id"]) is None
        assert db.get(m.ShiritoriMatch, theirs["id"]) is not None
        assert db.query(m.ShiritoriAction.user_id).all() == [(2,)]
        assert not db.query(m.MinigameRewardRound).count() and not db.query(m.MinigameLearningEvent).count()


def test_migration_0041_repeated_upgrade_preserves_rows():
    path = Path(__file__).resolve().parents[1] / "alembic/versions/0041_shiritori_matches.py"
    spec = importlib.util.spec_from_file_location("migration_0041", path)
    revision = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(revision)
    assert revision.down_revision == "0040"
    engine = sa.create_engine("sqlite://")
    with engine.begin() as connection:
        connection.execute(sa.text("CREATE TABLE users (id INTEGER PRIMARY KEY)"))
        with Operations.context(MigrationContext.configure(connection)):
            revision.upgrade()
            connection.execute(sa.text("INSERT INTO users (id) VALUES (1)"))
            connection.execute(sa.text(
                "INSERT INTO shiritori_matches (id, user_id, start_key, level, difficulty, mode, state, created_at, "
                "opens_at, deadline_at) VALUES ('m', 1, 's', 'N5', 'hard', 'practice', '{}', "
                "CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)"
            ))
            revision.upgrade()
            with pytest.raises(RuntimeError, match="Archive"):
                revision.downgrade()
        assert connection.execute(sa.text("SELECT id FROM shiritori_matches")).scalar_one() == "m"
        assert sa.inspect(connection).get_indexes("shiritori_actions")[0]["name"] == "ix_shiritori_action_owner_time"
    engine.dispose()
