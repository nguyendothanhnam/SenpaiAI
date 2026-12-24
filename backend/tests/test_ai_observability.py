import asyncio
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
import sys
from threading import Barrier
from types import SimpleNamespace

import httpx
import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session, sessionmaker

from app.api import admin_ai, auth, chat
from app.core.auth import AI_ADMIN_EMAIL, create_access_token
from app.core.config import settings
from app.core.database import Base, get_db
from app.models import database as m
from app.services import admin_access, ai_usage, data_setup, dictionary_service, grammar_practice_service
from app.services import interview_evaluator, listening_from_library, llm_service, ollama_service, shiritori_model_check, stt_service, vector_db
from app.services.ai_gateway import AiRequestContext, ai_scope, gateway, identify_user
from app.services.auth_sessions import start_admin_session


@pytest.fixture
def ctx(tmp_path):
    engine = sa.create_engine(f"sqlite:///{tmp_path / 'observability.sqlite'}")
    @sa.event.listens_for(engine, "connect")
    def setup(conn, _):
        conn.create_function("char_length", 1, len)
    Base.metadata.create_all(engine)
    factory = sessionmaker(bind=engine)
    with factory.begin() as db:
        _create = [m.User(email=AI_ADMIN_EMAIL if i == 0 else f"ai{i}@example.com", username=f"ai{i}", hashed_password="PRIVATE")
                   for i in range(3)]
        db.add_all(_create)
        db.flush()
        ids = tuple(user.id for user in _create)
        headers = [{"Authorization": "Bearer " + create_access_token({"sub": user.email, "role": "admin"})}
                   for user in _create]
    with factory.begin() as db:
        admin_access.change_access(db, AI_ADMIN_EMAIL, role="admin", actor_label="test-operator")
    with factory() as db:
        headers[0] = {"Authorization": "Bearer " + start_admin_session(db, db.get(m.User, ids[0]))["access_token"]}

    def database():
        with factory() as db:
            yield db

    app = FastAPI()
    app.add_middleware(AiRequestContext)
    for router in (auth.router, chat.router, admin_ai.router):
        app.include_router(router)
    app.dependency_overrides[get_db] = database
    with TestClient(app) as client:
        yield client, engine, factory, ids, headers
    engine.dispose()


def record(user_id=None, *, when=None, ms=20, feature="chat", outcome="success", estimated=False):
    return dict(user_id=user_id, owner_created_at=None, started_at=when or datetime.now(timezone.utc),
                provider="ollama", feature=feature, model="test:3b", input_tokens=12, output_tokens=8,
                duration_ms=ms, outcome=outcome, error_type="timeout" if outcome == "timeout" else None,
                estimated=estimated)


def test_admin_endpoints_fail_closed_and_are_read_only(ctx, monkeypatch):
    client, _, factory, (_, user_id, _), (admin, user, _) = ctx
    base = "/api/admin/ai"
    paths = [f"{base}/overview", f"{base}/users", f"{base}/users/{user_id}/usage",
             f"{base}/users/99999/usage", f"{base}/usage.csv"]
    for path in paths:
        assert client.get(path, headers=user).status_code == 403
        assert client.get(path).status_code == 403
    for path in paths[:3]:
        assert client.post(path, headers=admin, json={"role": "admin"}).status_code == 405
    assert client.put("/auth/me", headers=user, json={"role": "admin", "ai_locked": False}).status_code == 200
    assert client.get(paths[0], headers=user).status_code == 403
    assert client.get(paths[3], headers=admin).status_code == 404
    with factory() as db:
        for item in (record(user_id, ms=10), record(user_id, ms=20, outcome="timeout", estimated=True),
                     record(None, ms=100, feature="dictionary")):
            ai_usage.persist(db, item)
    overview = client.get(paths[0], headers=admin).json()
    assert overview["totals"]["calls"] == 3 and overview["error_rate"] == pytest.approx(1 / 3)
    assert overview["median_latency_ms"] == 20
    assert overview["top_users"]["items"][0]["user_id"] == user_id
    listing = client.get(paths[1], headers=admin, params={"q": "ai1@", "role": "user"}).json()["items"]
    assert listing[0]["email"] == "a***@e***" and listing[0]["calls"] == 2
    detail = client.get(paths[2], headers=admin, params={"limit": 1}).json()
    assert detail["has_more"] and len(detail["items"]) == 1 and detail["totals"]["input_tokens"] == 24
    assert detail["items"][0]["started_at"].endswith("+00:00")
    assert "question" not in detail["items"][0] and "answer" not in detail["items"][0]
    csv = client.get(paths[4], headers=admin, params={"feature": "dictionary"})
    assert csv.status_code == 200 and "dictionary" in csv.text and "ai1@" not in csv.text and "chat" not in csv.text
    assert client.get(paths[0], headers=admin, params={"start": "2000-01-01"}).status_code == 422
    monkeypatch.setattr(admin_ai, "READS_PER_MINUTE", 1)
    assert client.get(paths[0], headers=admin).status_code == 429


def test_final_admin_is_protected_during_simultaneous_changes(ctx):
    client, _, factory, (_, _, _), _ = ctx
    learning = {"Authorization": "Bearer " + create_access_token({"sub": AI_ADMIN_EMAIL})}
    assert client.delete("/auth/me", headers=learning).status_code == 403
    with factory() as db:
        with pytest.raises(HTTPException, match="409"):
            admin_access.change_access(db, AI_ADMIN_EMAIL, ai_locked=True)
    barrier = Barrier(2, timeout=5)

    def change(role):
        barrier.wait()
        try:
            with factory.begin() as db:
                admin_access.change_access(db, AI_ADMIN_EMAIL if role == "user" else "ai1@example.com", role=role)
            return True
        except HTTPException as exc:
            assert exc.detail in {"last_admin_required", "admin_account_restricted"}
            return False

    with ThreadPoolExecutor(max_workers=2) as pool:
        assert list(pool.map(change, ("user", "admin"))) == [False, False]
    with factory() as db:
        rows = db.scalars(sa.select(m.AdminAction)).all()
        assert len(rows) == 1 and rows[0].actor_label == "test-operator"


def test_promotion_cli_requires_explicit_operator_and_uses_only_existing_accounts(ctx, monkeypatch, capsys):
    _, _, factory, (admin_id, next_id, _), _ = ctx
    path = Path(__file__).parents[1] / "scripts/promote_admin.py"
    spec = spec_from_file_location("promote_admin_cli", path)
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    monkeypatch.setattr(module, "SessionLocal", factory)
    monkeypatch.setattr(module, "getuser", lambda: "fixture-operator")
    monkeypatch.setattr(settings, "ai_admin_emails", "ai1@example.com, missing@example.com")
    monkeypatch.setattr(sys, "argv", ["promote_admin.py", "--from-env"])
    with pytest.raises(SystemExit) as missing_consent:
        module.main()
    assert missing_consent.value.code == 2
    monkeypatch.setattr(sys, "argv", ["promote_admin.py", "--from-env", "--confirm-ownership"])
    with pytest.raises(SystemExit) as failed_list:
        module.main()
    assert failed_list.value.code == 1
    with factory() as db:
        assert db.get(m.User, next_id).role == "user"
    with factory.begin() as db:
        db.get(m.User, admin_id).role = "user"
    monkeypatch.setattr(settings, "ai_admin_emails", AI_ADMIN_EMAIL.upper())
    module.main()
    assert str(admin_id) in capsys.readouterr().out
    with factory() as db:
        event = db.scalar(sa.select(m.AdminAction).where(m.AdminAction.target_id == admin_id,
                                                        m.AdminAction.actor_label == "fixture-operator"))
        assert event.before["role"] == "user" and event.after["role"] == "admin"
        assert event.actor_label == "fixture-operator"


def test_real_and_estimated_tokens_timeout_and_logging_failure(monkeypatch):
    records = []
    monkeypatch.setattr(gateway, "sink", records.append)
    model = "provider:test"
    with ai_scope("translation", new_request=True):
        identify_user(SimpleNamespace(id=7, created_at=None))
        assert gateway.ollama_sdk(lambda **_: {"prompt_eval_count": 80, "eval_count": 13, "response": "PRIVATE"},
                                  model=model, prompt="PRIVATE PROMPT")["response"] == "PRIVATE"
        assert gateway.ollama_sdk(lambda **_: {"message": {"content": "abcdefgh"}}, model=model,
                                  messages=[{"content": "abcd字"}])["message"]["content"] == "abcdefgh"
        def timeout(**_):
            raise httpx.ReadTimeout("hidden stack secret")
        with pytest.raises(httpx.ReadTimeout):
            gateway.ollama_sdk(timeout, model=model, prompt="abcdefgh")

    async def generate(_):
        return SimpleNamespace(llm_output={"token_usage": {"prompt_tokens": 11, "completion_tokens": 6}},
                               generations=[[SimpleNamespace(text="PRIVATE RESPONSE")]])
    asyncio.run(gateway.openai(SimpleNamespace(agenerate=generate), [[]]))
    assert [(row["input_tokens"], row["output_tokens"], row["estimated"]) for row in records] == [
        (80, 13, False), (2, 2, True), (2, 0, True), (11, 6, False),
    ]
    assert records[2]["outcome"] == "timeout" and records[0]["user_id"] == 7 and records[3]["user_id"] is None
    assert records[0]["feature"] == "translation" and records[3]["provider"] == "openai"
    assert "PRIVATE" not in str(records) and "hidden stack secret" not in str(records)

    def broken(_):
        raise OSError("log sink unavailable")
    monkeypatch.setattr(gateway, "sink", broken)
    assert gateway.ollama_sdk(lambda **_: {"response": "unchanged"}, model=model, prompt="text") == {"response": "unchanged"}


def test_worker_aggregates_timezone_prunes_and_drops_deleted_account(ctx, monkeypatch):
    _, _, factory, (_, user_id, _), _ = ctx
    monkeypatch.setattr(settings, "app_timezone", "Asia/Ho_Chi_Minh")
    current = ai_usage.local_day()
    near_midnight_utc = datetime.combine(current - timedelta(days=1), datetime.min.time(), tzinfo=timezone.utc).replace(hour=18)
    with ai_usage.UsageWorker(factory) as worker:
        worker.submit(record(user_id, when=near_midnight_utc))
        worker.submit(record(user_id, when=near_midnight_utc, outcome="timeout", estimated=True))
        worker.submit(record(99999))
    assert ai_usage.local_day(near_midnight_utc) == current
    with factory() as db:
        entry = db.scalars(sa.select(m.AiUsageDaily)).one()
        assert (entry.day, entry.calls, entry.failures, entry.timeouts, entry.estimates) == (current, 2, 1, 1, 1)
        db.execute(sa.update(m.AiUsageEvent).values(day=current - timedelta(days=100)))
        db.commit()
        assert ai_usage.prune(db, current) == (2, 0)
        assert db.scalars(sa.select(m.AiUsageDaily)).one().calls == 2
        db.execute(sa.update(m.AiUsageDaily).values(day=current - timedelta(days=731)))
        db.commit()
        assert ai_usage.prune(db, current) == (0, 1)


def test_personal_export_and_deletion_are_user_scoped(ctx, monkeypatch):
    client, _, factory, (_, user_id, other_id), (_, user, _) = ctx
    with factory() as db:
        ai_usage.persist(db, record(user_id, feature="own_feature"))
        ai_usage.persist(db, record(other_id, feature="other_private_feature"))
    legacy = client.get("/auth/me/export", headers=user)
    assert legacy.status_code == 200, legacy.text
    assert legacy.json()["ai_plans"]["events"][0]["feature"] == "own_feature"
    archive = client.get("/auth/me/export/download", headers=user)
    assert archive.status_code == 200, archive.text
    assert archive.json()["tables"]["ai_usage_daily"][0]["calls"] == 1
    assert "other_private_feature" not in legacy.text + archive.text
    report = client.get("/auth/me/export/report?language=en", headers=user)
    assert report.status_code == 200 and "20 tokens recorded" in report.text
    monkeypatch.setattr(chat.chroma_service, "delete_user", lambda _: None)
    assert client.delete("/auth/me", headers=user).status_code == 204
    with factory() as db:
        for model in (m.AiUsageEvent, m.AiUsageDaily):
            assert db.scalars(sa.select(model.user_id)).all() == [other_id]


def test_revision_is_repeatable_and_old_accounts_are_regular():
    path = Path(__file__).parents[1] / "alembic/versions/0045_ai_observability.py"
    spec = spec_from_file_location("usage_revision", path)
    revision = module_from_spec(spec)
    spec.loader.exec_module(revision)
    assert revision.down_revision == "0044"
    engine = sa.create_engine("sqlite://")
    with engine.begin() as connection:
        connection.exec_driver_sql("CREATE TABLE users (id INTEGER PRIMARY KEY)")
        connection.exec_driver_sql("INSERT INTO users (id) VALUES (42)")
        with Operations.context(MigrationContext.configure(connection)):
            revision.upgrade()
            revision.upgrade()
        assert connection.exec_driver_sql("SELECT role, ai_locked FROM users").one() == ("user", 0)
        assert connection.exec_driver_sql("SELECT count(*) FROM admin_access_guard").scalar_one() == 1
    engine.dispose()


def response(data):
    return SimpleNamespace(raise_for_status=lambda: None, json=lambda: data)


def test_chat_keeps_working_with_old_limit_and_ai_lock(ctx, monkeypatch):
    client, _, factory, (_, user_id, _), (_, user, _) = ctx
    with factory.begin() as db:
        db.get(m.User, user_id).ai_locked = True
        db.add(m.AiPlanVersion(plan_code="default", version=1, monthly_limit=0, published_at=datetime.now(timezone.utc)))
    monkeypatch.setattr(chat, "question_kind", lambda _: "translation")
    for method in ("local_translation", "local_knowledge", "library_knowledge"):
        monkeypatch.setattr(chat, method, lambda *args: ("", [], None))
    monkeypatch.setattr(chat.japanese_service, "provider", "ollama")
    monkeypatch.setattr(chat.japanese_service, "service", llm_service.ollama_service, raising=False)
    payload = {"done": True, "message": {"content": "Thank you."}, "prompt_eval_count": 50, "eval_count": 12}

    class Client:
        def __init__(self, **_):
            pass
        def __enter__(self):
            return self
        def __exit__(self, *_):
            pass
        def post(self, *_args, **_kwargs):
            return response(payload)
        def get(self, *_args, **_kwargs):
            return response({"models": []})

    monkeypatch.setattr(httpx, "Client", Client)
    with ai_usage.UsageWorker(factory):
        result = client.post("/chat/message", headers=user, json={
            "message": "Translate よろしくお願いします into English. PRIVATE_PROMPT", "response_language": "en",
        })
    assert result.status_code == 200, result.text
    with factory() as db:
        events = db.scalars(sa.select(m.AiUsageEvent)).all()
        assert events and all((event.user_id, event.feature, event.input_tokens) == (user_id, "chat", 50) for event in events)


def test_runtime_model_paths_converge_on_the_gateway(monkeypatch):
    events = []
    monkeypatch.setattr(gateway, "sink", events.append)
    monkeypatch.setattr(settings, "llm_provider", "ollama")
    service = ollama_service.ollama_service
    monkeypatch.setattr(service, "check_ollama_connection", lambda: True)
    draft = {"title": "Title", "segments": [{"ja": "こんにちは", "vi": "Xin chào"}] * 4}
    http_replies = iter(['{"meaning_vi":"chào hỏi"}', '{"coverage":"full","evidence":1}', "[]", "[]"])
    sdk_replies = iter(["voice reply", json.dumps(draft)])

    def measured(content):
        return {"done": True, "prompt_eval_count": 7, "eval_count": 3, "message": {"content": content}}

    class Client:
        def __init__(self, **_):
            pass
        def __enter__(self):
            return self
        def __exit__(self, *_):
            pass
        def post(self, url, **_):
            return response({"embedding": [1] * 768} if url.endswith("/embeddings") else measured(next(http_replies)))

    class AsyncClient:
        def __init__(self, **_):
            pass
        async def __aenter__(self):
            return self
        async def __aexit__(self, *_):
            pass
        async def post(self, _url, *, json):
            props = json["format"].get("properties", {})
            return response(measured('{"sentence_meaning":"meaning"}' if "sentence_meaning" in props else "checked"))

    monkeypatch.setattr(httpx, "Client", Client)
    monkeypatch.setattr(httpx, "AsyncClient", AsyncClient)
    monkeypatch.setattr(httpx, "post", lambda *_args, **_kwargs: response({"embedding": [1] * 768}))
    monkeypatch.setattr(ollama_service.ollama, "chat", lambda **_: measured(next(sdk_replies)))
    with ai_scope("dictionary"):
        assert dictionary_service.local_translate(SimpleNamespace(japanese_word="挨拶", reading="あいさつ", meaning_en="greeting")) == "chào hỏi"
    with ai_scope("internship"):
        assert interview_evaluator._sync_fast_semantic_classify("挨拶", "greeting", ["こんにちは"])["coverage"] == "full"
    with ai_scope("analysis"):
        assert asyncio.run(service.analyze_grammar("挨拶"))["sentence_meaning"] == "meaning"
    with ai_scope("voice"):
        assert asyncio.run(llm_service.japanese_service.voice_completion("system", "input")) == "voice reply"
    with ai_scope("listening"):
        assert len(asyncio.run(listening_from_library.generate_listening_draft("document", "N5", ""))["segments"]) == 4
    with ai_scope("grammar_practice"):
        kind = next(iter(grammar_practice_service.QUESTION_TYPES))
        assert asyncio.run(grammar_practice_service.generate_raw_questions("N5", "rule", kind, 1)) == "[]"
        assert asyncio.run(grammar_practice_service.generate_raw_questions_from_document("N5", kind, 1, "source")) == "[]"
    with ai_scope("shiritori"):
        assert asyncio.run(shiritori_model_check._generate("ことば")) == "checked"
    with ai_scope("library"):
        assert len(vector_db.chroma_service.get_embedding("fixture-observability-text")) == 768
    assert len(data_setup.real_embedding(settings, "fixture")) == 768
    monkeypatch.setattr(stt_service, "_transcribe_with_model", lambda _: {"text": "private transcription"})
    assert asyncio.run(stt_service.transcribe_audio(b"sample"))["text"] == "private transcription"
    assert [row["feature"] for row in events] == [
        "dictionary", "internship", "analysis", "voice", "listening", "grammar_practice", "grammar_practice",
        "shiritori", "library", "data_setup_index", "speech_transcription",
    ]
    assert all((row["input_tokens"], row["output_tokens"]) == (7, 3) for row in events[:8])
    assert [row["estimated"] for row in events[-3:]] == [True, True, True]


def test_ollama_fallback_and_openai_runtime_adapters_are_measured(monkeypatch):
    events = []
    monkeypatch.setattr(gateway, "sink", events.append)
    ollama = ollama_service.ollama_service
    monkeypatch.setattr(ollama, "check_ollama_connection", lambda: True)

    def fail(**_):
        raise ValueError("provider-private")

    monkeypatch.setattr(ollama_service.ollama, "chat", fail)
    monkeypatch.setattr(ollama_service.ollama, "generate", lambda **_: {
        "response": "fallback", "prompt_eval_count": 6, "eval_count": 2,
    })
    assert ollama._call_ollama("private", max_retries=0) == "fallback"

    draft = {"title": "Title", "segments": [{"ja": "はい", "vi": "Vâng"}] * 4}
    replies = iter(["voice", "[]", "[]", json.dumps(draft)])

    async def generate(_):
        return SimpleNamespace(llm_output={"token_usage": {"prompt_tokens": 15, "completion_tokens": 4}},
                               generations=[[SimpleNamespace(text=next(replies))]])

    monkeypatch.setattr(settings, "llm_provider", "openai")
    monkeypatch.setattr(llm_service.japanese_service, "provider", "openai")
    monkeypatch.setattr(llm_service.japanese_service, "llm", SimpleNamespace(agenerate=generate), raising=False)
    assert asyncio.run(llm_service.japanese_service.voice_completion("system", "input")) == "voice"
    kind = next(iter(grammar_practice_service.QUESTION_TYPES))
    assert asyncio.run(grammar_practice_service.generate_raw_questions("N5", "rule", kind, 1)) == "[]"
    assert asyncio.run(grammar_practice_service.generate_raw_questions_from_document("N5", kind, 1, "source")) == "[]"
    assert len(asyncio.run(listening_from_library.generate_listening_draft("document", "N5", ""))["segments"]) == 4
    assert [item["outcome"] for item in events] == ["error", "success", "success", "success", "success", "success"]
    assert events[1]["output_tokens"] == 2
    assert all((row["provider"], row["input_tokens"], row["output_tokens"]) == ("openai", 15, 4) for row in events[2:])
    assert "provider-private" not in str(events)
