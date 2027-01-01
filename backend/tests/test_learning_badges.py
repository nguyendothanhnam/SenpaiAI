import csv
import importlib.util
import json
import sys
import zipfile
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from io import BytesIO, StringIO
from pathlib import Path
from types import SimpleNamespace
from uuid import uuid4

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.api import auth, badges as routes, daily, notifications
from app.core.auth import create_access_token
from app.core.database import Base, get_db
from app.data import badge_catalog as catalog
from app.models import database as m
from app.services import badge_events, badges
from scripts.backfill_badges import backfill

BASE = datetime(2026, 10, 1, 12, tzinfo=timezone.utc)


@pytest.fixture
def env(tmp_path):
    engine = sa.create_engine(f"sqlite:///{tmp_path / 'badges.sqlite'}")

    @sa.event.listens_for(engine, "connect")
    def sqlite_extensions(connection, _record):
        connection.create_function("char_length", 1, len)
        connection.execute("PRAGMA foreign_keys=ON")

    Base.metadata.create_all(engine)
    sessions = sessionmaker(bind=engine)
    with sessions.begin() as db:
        db.add_all(m.User(id=key, username=f"learner{key}", email=f"learner{key}@example.com",
                         hashed_password="unused") for key in (1, 2))

    def test_db():
        with sessions() as db:
            yield db

    app = FastAPI()
    for router in (routes.router, auth.router, daily.router, notifications.router):
        app.include_router(router)
    app.dependency_overrides[get_db] = test_db
    headers = [{"Authorization": f"Bearer {create_access_token({'sub': f'learner{key}@example.com'})}"}
               for key in (1, 2)]
    with TestClient(app) as client:
        yield client, sessions, headers
    engine.dispose()


def tasks(db, owner, count, *, skip=0):
    db.add_all(m.DailyTask(
        user_id=owner, task_date=(BASE + timedelta(days=index)).date(), status="completed",
        total_items=1, completed_at=BASE + timedelta(days=index), streak_after=index + 1,
    ) for index in range(skip, skip + count))
    db.flush()


def task_item(db, task, index, source, correct=True):
    db.add(m.DailyTaskItem(
        daily_task_id=task.id, position=index, item_type="kanji", source_id=source,
        question_type="choice", payload={}, answer_key={}, is_correct=correct, answered_at=BASE,
    ))


def collection(client, headers, method="post"):
    path = "/badges/evaluate" if method == "post" else "/badges"
    response = getattr(client, method)(path, headers=headers)
    assert response.status_code == 200, response.text
    return {(item["code"], item["tier"]): item for item in response.json()["items"]}


def test_daily_and_streak_thresholds_read_only_and_account_scope(env):
    client, sessions, (owner, other) = env
    with sessions.begin() as db:
        tasks(db, 1, 2)
        tasks(db, 2, 1)
        db.add(m.DailyTask(user_id=1, task_date=BASE.date() + timedelta(days=4), total_items=1, streak_after=100))
    assert collection(client, owner)[("streak", "bronze")]["progress"] == 2
    with sessions.begin() as db:
        tasks(db, 1, 1, skip=2)
    assert not collection(client, owner, "get")[("daily", "bronze")]["earned_at"]
    badges_list = collection(client, owner)
    assert badges_list[("streak", "bronze")]["earned_at"]
    assert badges_list[("daily", "bronze")]["earned_at"]
    assert badges_list[("streak", "silver")]["progress"] == 3
    assert ("chat", "gold") not in badges_list
    assert collection(client, other)[("streak", "bronze")]["progress"] == 1
    assert client.get("/badges").status_code in (401, 403)


def test_grammar_and_daily_kanji_require_distinct_graded_answers(env):
    _, sessions, _ = env
    with sessions.begin() as db:
        tasks(db, 1, 1)
        db.add(m.DailyTask(user_id=1, task_date=BASE.date() + timedelta(days=1), total_items=1))
        session = m.LearningSession(user_id=1, session_type="grammar")
        questions = [m.GrammarQuestion(jlpt_level="N5", question_type="fill_blank", prompt=f"Q{index}",
                     payload={}, correct_answer="は", explanation_vi="Ví dụ", source="seed" if index < 6 else "manual")
                     for index in range(7)]
        db.add_all([session, *questions])
        db.flush()
        completed, unfinished = db.scalars(sa.select(m.DailyTask).order_by(m.DailyTask.task_date)).all()
        for index in range(4):
            task_item(db, completed, index, str(index))
        task_item(db, completed, 4, "0")
        task_item(db, completed, 5, "wrong", False)
        task_item(db, unfinished, 0, "unfinished")

        def answer(question, correct=True):
            db.add(m.GrammarPracticeAttempt(user_id=1, learning_session_id=session.id, question_id=question.id,
                   jlpt_level="N5", question_type="fill_blank", user_answer="は", is_correct=correct))

        for question in questions[:4]:
            answer(question)
        answer(questions[0])
        answer(questions[5], False)
        answer(questions[6])
        db.flush()
        assert badges.progress(db, 1, ("grammar", "kanji")) == {"grammar": 4, "kanji": 4}
        answer(questions[4])
        task_item(db, completed, 6, "fifth")
    with sessions() as db:
        _, awarded = badges.evaluate(db, 1, ("grammar", "kanji"))
        assert {(badge.code, badge.tier) for badge in awarded} == {("grammar", "bronze"), ("kanji", "bronze")}


def test_writing_and_listening_ignore_ineligible_attempts(env):
    _, sessions, _ = env
    with sessions.begin() as db:
        official = m.ListeningLesson(title="Official", jlpt_level="N5", topic="daily", segments=[], is_published=True)
        personal = m.ListeningLesson(title="Personal", jlpt_level="N5", topic="daily", segments=[], is_published=True,
                                     created_by=1, source="video")
        db.add_all([official, personal])
        db.flush()

        def listen(lesson, score):
            db.add(m.ListeningAttempt(user_id=1, lesson_id=lesson.id, mode="comprehension", score=score))

        def write(character, mode, strictness, passed):
            db.add(m.KanjiWritingAttempt(user_id=1, attempt_key=str(uuid4()), kanji=character,
                   jlpt_level="N5", mode=mode, result={"passed": passed, "strictness": strictness}))

        listen(official, 79.9)
        listen(personal, 100)
        write("火", "practice", "standard", True)
        write("水", "test", "easy", True)
        write("木", "test", "strict", False)
        db.flush()
        assert badges.progress(db, 1, ("listening", "writing")) == {"listening": 0, "writing": 0}
        listen(official, 80)
        listen(official, 100)
        write("日", "test", "standard", True)
        write("日", "test", "strict", True)
    with sessions() as db:
        assert badges.progress(db, 1, ("listening", "writing")) == {"listening": 1, "writing": 1}


def test_flashcard_server_assessments_and_placement_day_boundaries(env):
    _, sessions, _ = env
    with sessions.begin() as db:
        deck = m.FlashcardDeck(user_id=1, title="Official assessment records")
        db.add(deck)
        db.flush()
        db.add(m.FlashcardSession(user_id=1, request_key="reported", payload_hash="unused", mode="test",
               card_count=10, correct=10, wrong=0, duration_seconds=10, results=[], created_at=BASE))

        def flash(total, accuracy, mode="test", status="completed", at=BASE):
            key = str(uuid4())
            db.add(m.FlashcardAssessment(id=key, user_id=1, deck_id=deck.id, request_key=key,
                   payload_hash="unused", mode=mode, status=status, questions=[],
                   result={"total": total, "accuracy": accuracy}, created_at=at))

        def placement(evidence="sufficient", demo=False, confirmed=BASE, mode="adaptive"):
            db.add(m.PlacementAttempt(user_id=1, status="completed", language="vi", bank={}, available_levels=["N5"],
                   assessment_mode=mode, confirmed_at=confirmed, result={"evidence_status": evidence, "is_demo": demo}))

        flash(4, 100)
        flash(5, 79)
        flash(10, 100, mode="learn")
        flash(10, 100, status="active")
        placement(evidence="insufficient")
        placement(demo=True)
        placement(confirmed=None)
        placement(mode="legacy")
        db.flush()
        assert badges.progress(db, 1, ("flashcard", "placement")) == {"flashcard": 0, "placement": 0}
        flash(5, 80)
        flash(10, 100)
        placement()
        placement()
        db.flush()
        assert badges.progress(db, 1, ("flashcard", "placement")) == {"flashcard": 1, "placement": 1}
        flash(5, 80, at=BASE + timedelta(days=1))
        placement(confirmed=BASE + timedelta(days=1))
    with sessions() as db:
        assert badges.progress(db, 1, ("flashcard", "placement")) == {"flashcard": 2, "placement": 2}


def test_minigame_requires_a_settled_receipt_and_graded_review(env):
    _, sessions, _ = env
    with sessions.begin() as db:
        def receipt(status, at=BASE):
            key = str(uuid4())
            db.add(m.MinigameRewardRound(id=key, client_id=key, user_id=1, game="falling", level="N5",
                started_at=at - timedelta(minutes=4), finished_at=at, coins=30,
                result={"status": status, "correct": 999, "mistakes": 0}))

        def review(owner, at, source="kanji", game="review", action="reviewed"):
            db.add(m.MinigameLearningEvent(user_id=owner, event_key=str(uuid4()), game=game, source_type=source,
                   source_id="日", action=action, answer="にち", created_at=at))

        receipt("awarded")
        receipt("expired", BASE + timedelta(days=1))
        receipt("quit", BASE + timedelta(days=1))
        review(1, BASE + timedelta(days=1))
        review(1, BASE, source="mechanic")
        review(1, BASE, game="ninja")
        review(1, BASE, action="wrong")
        review(1, BASE - timedelta(minutes=5))
        review(2, BASE)
        db.flush()
        assert badges.progress(db, 1, ("minigame",))["minigame"] == 0
        review(1, BASE)
        receipt("capped")
    with sessions() as db:
        assert badges.progress(db, 1, ("minigame",))["minigame"] == 1
        assert badges.progress(db, 2, ("minigame",))["minigame"] == 0


def test_grounded_chat_library_and_hidden_badge(env):
    client, sessions, (owner, _) = env
    with sessions.begin() as db:
        official, second, private = [
            m.Document(title=name, content="は", document_type="lesson", user_id=author)
            for name, author in (("Official", None), ("Second", None), ("Private", 1))
        ]
        db.add_all([official, second, private])
        db.flush()
        official, second, private = official.id, second.id, private.id

        def message(day, docs, *, user=1, bad_link=False):
            sources = [{"id": str(doc), "type": "lesson",
                        "url": "/fake" if bad_link else f"/library?doc_id={doc}"} for doc in docs]
            db.add(m.ChatHistory(user_id=user, question="は", answer="例文です", sources=sources,
                                 created_at=BASE + timedelta(days=day)))

        message(0, [official, private])
        message(0, [official])
        message(1, [second], bad_link=True)
        message(2, [second], user=2)
        message(1, [private])
        db.flush()
        assert badges.progress(db, 1, ("chat", "library")) == {"chat": 1, "library": 1}
        message(1, [second])
        message(2, [official])
    result = collection(client, owner)
    assert result[("library", "bronze")]["earned_at"] and result[("chat", "bronze")]["earned_at"]
    assert ("chat", "gold") not in result
    with sessions.begin() as db:
        for day in range(3, 30):
            message(day, [official])
    assert collection(client, owner)[("chat", "gold")]["hidden"] is True


def test_idempotent_backfill_on_demand_replay_and_coin_cap(env, monkeypatch):
    client, sessions, (owner, _) = env
    monkeypatch.setattr(catalog, "LIFETIME_COIN_CAP", 5)
    with sessions.begin() as db:
        tasks(db, 1, 60)
    assert backfill(sessions, user_id=1) == {"accounts": 1, "badges": 6, "errors": 0}
    assert backfill(sessions, user_id=1, apply=True) == {"accounts": 1, "badges": 6, "errors": 0}
    assert backfill(sessions, user_id=1, apply=True) == {"accounts": 1, "badges": 0, "errors": 0}
    assert client.get("/notifications", headers=owner).json() == []
    assert len(client.get("/badges/unseen", headers=owner).json()) == 6
    assert collection(client, owner)[("streak", "gold")]["coins_granted"] == 3
    with sessions() as db:
        transactions = db.scalars(sa.select(m.PointTransaction).where(m.PointTransaction.ref_type == "learning_badge")).all()
        assert [(row.ref_id, row.amount) for row in transactions] == [("streak:silver", 2), ("streak:gold", 3)]
        assert db.get(m.UserGameProfile, 1).points_balance == 5


def test_parallel_awards_and_pin_lock_are_idempotent(env):
    client, sessions, (owner, _) = env
    with sessions.begin() as db:
        tasks(db, 1, 60)
    with ThreadPoolExecutor(max_workers=4) as pool:
        results = list(pool.map(lambda _: collection(client, owner), range(4)))
    assert all(result[("streak", "gold")]["earned_at"] for result in results)
    with sessions() as db:
        assert db.query(m.UserBadge).count() == 6
        assert db.query(m.PointTransaction).count() == 4
        assert db.get(m.UserGameProfile, 1).points_balance == catalog.LIFETIME_COIN_CAP
        assert db.query(m.Notification).count() == 6
    paths = [f"/badges/{code}/{tier}/pin" for code in ("streak", "daily") for tier in catalog.TIERS]
    with ThreadPoolExecutor(max_workers=6) as pool:
        statuses = list(pool.map(lambda path: client.put(path, headers=owner).status_code, paths))
    assert sorted(statuses) == [200] * 3 + [409] * 3
    assert client.put(paths[statuses.index(200)], headers=owner).status_code == 200
    assert client.delete(paths[statuses.index(200)], headers=owner).status_code == 200
    assert client.put(paths[statuses.index(409)], headers=owner).status_code == 200


def test_events_run_after_commit_and_worker_failure_cannot_break_daily(env, monkeypatch):
    client, sessions, (owner, _) = env
    monkeypatch.setattr(badge_events, "_pending", OrderedDict())
    monkeypatch.setattr(daily, "app_today", lambda: BASE.date())
    badge_events.install(sessions)
    badge_events.install(sessions)
    with sessions() as db:
        tasks(db, 2, 1)
        assert not badge_events.process_one(sessions)
        db.rollback()
    assert not badge_events.process_one(sessions)

    with sessions.begin() as db:
        task = m.DailyTask(user_id=1, task_date=BASE.date(), total_items=1, correct_count=1)
        db.add(task)
        db.flush()
        task_item(db, task, 0, "日")
    assert not badge_events.process_one(sessions)
    with monkeypatch.context() as scoped:
        def unavailable(*args, **kwargs):
            raise RuntimeError("expected test failure")
        scoped.setattr(badge_events, "evaluate", unavailable)
        assert client.post("/daily/complete", headers=owner).status_code == 200
        assert badge_events.process_one(sessions)
    with sessions() as db:
        assert db.query(m.DailyTask).filter_by(user_id=1).one().status == "completed"
        assert db.query(m.PointTransaction).filter_by(user_id=1).count() == 2
    with sessions.begin() as db:
        tasks(db, 1, 2, skip=1)
    assert badge_events.process_one(sessions)
    assert {(item["code"], item["tier"]) for item in client.get("/badges/unseen", headers=owner).json()} == {
        ("daily", "bronze"), ("streak", "bronze"),
    }


def test_views_pins_export_and_deletion_are_owned(env, monkeypatch):
    client, sessions, (owner, other) = env
    with sessions.begin() as db:
        tasks(db, 1, 3)
        tasks(db, 2, 3)
    collection(client, owner)
    collection(client, other)
    path = "/badges/streak/bronze/pin"
    assert client.put(path, headers=owner).json()["pin_slot"] == 1
    assert collection(client, other, "get")[("streak", "bronze")]["pin_slot"] is None
    assert client.put("/badges/daily/gold/pin", headers=owner).status_code == 404
    assert client.post("/badges/seen", headers=owner).json() == {"updated": 2}
    assert client.post("/badges/seen", headers=owner).json() == {"updated": 0}
    assert client.get("/badges/unseen", headers=owner).json() == []
    assert len(client.get("/badges/unseen", headers=other).json()) == 2
    assert len(client.get("/notifications", headers=owner).json()) == 2
    legacy = client.get("/auth/me/export", headers=owner).json()
    archive_json = client.get("/auth/me/export/download", headers=owner).json()
    for rows in (legacy["badges"], archive_json["tables"]["user_badges"]):
        assert len(rows) == 2
        assert {row["user_id"] for row in rows} == {1}
        assert all(row["seen_at"] and row["progress_snapshot"] == {"count": 3, "threshold": 3} for row in rows)
        assert sorted(row["badge_code"] for row in rows if row["pin_slot"]) == ["streak"]
    archive = client.get("/auth/me/export/download?format=zip", headers=owner)
    with zipfile.ZipFile(BytesIO(archive.content)) as bundle:
        with StringIO(bundle.read("user_badges.csv").decode("utf-8-sig")) as csvfile:
            assert {row["user_id"] for row in csv.DictReader(csvfile)} == {"1"}
    monkeypatch.setitem(sys.modules, "app.services.vector_db", SimpleNamespace(
        chroma_service=SimpleNamespace(delete_user=lambda user_id: None),
    ))
    assert client.delete("/auth/me", headers=owner).status_code == 204
    with sessions() as db:
        for model in (m.UserBadge, m.Notification):
            assert {row.user_id for row in db.query(model).all()} == {2}


def test_migration_upgrade_can_repeat():
    path = Path(__file__).parents[1] / "alembic/versions/0040_learning_badges.py"
    spec = importlib.util.spec_from_file_location("badges_migration", path)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    assert migration.down_revision == "0039"
    engine = sa.create_engine("sqlite://")
    with engine.begin() as connection:
        connection.exec_driver_sql("CREATE TABLE users (id INTEGER PRIMARY KEY)")
        connection.exec_driver_sql("INSERT INTO users VALUES (1)")
        migration.op = Operations(MigrationContext.configure(connection))
        migration.upgrade()
        connection.exec_driver_sql("INSERT INTO user_badges (user_id,badge_code,tier,earned_at,progress_snapshot) VALUES (1,'daily','bronze',CURRENT_TIMESTAMP,'{}')")
        migration.upgrade()
        assert connection.exec_driver_sql("SELECT count(*) FROM user_badges").scalar_one() == 1
        with pytest.raises(sa.exc.IntegrityError):
            connection.exec_driver_sql("UPDATE user_badges SET pin_slot=4")
    engine.dispose()


def test_catalog_is_covered_by_both_shared_locales():
    assert len(catalog.CATALOG) == len(catalog.BY_KEY) == 33
    assert sum(badge.coins for badge in catalog.CATALOG) <= catalog.LIFETIME_COIN_CAP
    locales = Path(__file__).parents[2] / "frontend/src/i18n/locales"
    for language in ("vi", "en"):
        labels = json.loads((locales / language / "profile.json").read_text(encoding="utf-8"))
        for badge in catalog.CATALOG:
            for key in (badge.name_key, badge.description_key):
                entry = labels
                for part in key.split("."):
                    entry = entry[part]
                assert entry
                if key == badge.description_key:
                    assert "{{count}}" in entry
