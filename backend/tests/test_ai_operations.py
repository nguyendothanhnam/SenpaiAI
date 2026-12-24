import asyncio
import json
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from decimal import Decimal
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from threading import Barrier
from types import SimpleNamespace

import httpx
import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import admin_ai, auth
from app.core.config import settings
from app.core.database import get_db
from app.models import database as m
from app.services import ai_gateway, ai_operations, ai_provider, ai_quota, ai_usage, auth_throttle
from app.services.ai_gateway import AiGateway, AiRequestContext, ai_scope, identify_user, local_only, use_fallback
from app.services.ai_provider import CompletionTarget
from app.services.ai_quota import AiPolicyError
from test_ai_packages import fixture  # noqa: F401


@pytest.fixture
def provider(fixture, monkeypatch):
    _, factory, _, (_, owner, _), (_, headers, _) = fixture
    monkeypatch.setattr(settings, "ai_external_features", ["chat", "listening"])
    monkeypatch.setattr(settings, "openai_model", "test-standard")
    monkeypatch.setattr(settings, "compatible_ai_model", "test-alternate")
    monkeypatch.setattr(settings, "compatible_ai_base_url", "https://second.example.test/v1")
    monkeypatch.setenv("OPENAI_API_KEY", "secret-openai-test")
    monkeypatch.setenv("COMPATIBLE_AI_API_KEY", "secret-compatible-test")
    monkeypatch.setattr(ai_gateway, "wait_retry", lambda *args: True)
    monkeypatch.setattr(ai_operations, "get_rate", lambda *args: (Decimal("1"), Decimal("2")))
    engine = AiGateway()
    engine.quota_factory = factory
    records, requests, outcomes = [], [], []
    engine.sink = records.append
    original = httpx.Client

    def respond(request):
        requests.append(request)
        item = outcomes.pop(0)
        if item == "timeout":
            raise httpx.ReadTimeout("secret-compatible-test", request=request)
        if item == "echo":
            return httpx.Response(200, json={"choices": [{"message": {
                "content": "secret-compatible-test, secret-openai-test, package-1@example.com"
            }}]})
        if item != 200:
            return httpx.Response(item, text="remote secret-compatible-test user email")
        return httpx.Response(200, json={
            "choices": [{"message": {"content": json.dumps({
                "title": "Public", "description": "", "segments": [{"ja": "練習", "vi": "Luyện tập"}] * 4,
            })}, "finish_reason": "stop"}],
            "usage": {"prompt_tokens": 10, "completion_tokens": 5},
        })

    monkeypatch.setattr(ai_provider.httpx, "Client",
                        lambda **kwargs: original(**kwargs, transport=httpx.MockTransport(respond)))
    return engine, factory, owner, headers, records, requests, outcomes


def model_call(engine, factory, owner, provider="compatible", feature="chat", safe=True):
    with factory() as db, ai_scope(feature, new_request=True):
        identify_user(db.get(m.User, owner))
        target = CompletionTarget(provider, "test-alternate" if provider == "compatible" else "test-standard")
        message = SimpleNamespace(type="human", content="package-1 package-1@example.com phone: 0912345678")
        return asyncio.run(engine.openai(target, [[message]], replay_safe=safe))


def test_external_success_retries_pricing_and_no_identity(provider, caplog):
    engine, factory, owner, _, records, requests, outcomes = provider
    outcomes.extend([429, 200])
    result = model_call(engine, factory, owner)
    assert "Public" in result.generations[0][0].text
    assert len(requests) == 2
    for request in requests:
        assert request.url.host == "second.example.test"
        assert request.headers["authorization"] == "Bearer secret-compatible-test"
        payload = json.loads(request.content)
        assert set(payload) == {"model", "stream", "max_tokens", "messages", "temperature"}
        assert "package-1" not in str(payload) and "0912345678" not in str(payload)
    assert [row["estimated_cost_microusd"] for row in records] == [0, 20]
    serialized = str(records) + caplog.text
    assert "secret-compatible-test" not in serialized and "package-1" not in serialized
    with factory() as db:
        assert ai_operations.budget_status(db, ai_usage.local_day())["estimated_microusd"] == 20
        for row in records:
            ai_usage.persist(db, row)
        assert db.scalar(sa.select(sa.func.sum(m.AiUsageDaily.estimated_cost_microusd))) == 20


def test_timeout_and_non_replayable_requests_are_not_retried(provider, caplog):
    engine, factory, owner, _, records, requests, outcomes = provider
    outcomes.append("timeout")
    with pytest.raises(AiPolicyError, match="ai_service_unavailable") as error:
        model_call(engine, factory, owner)
    assert "secret-compatible-test" not in str(error.value) + caplog.text
    assert records[0]["outcome"] == "timeout" and records[0]["estimated_cost_microusd"] > 20
    outcomes.append(503)
    with pytest.raises(AiPolicyError):
        model_call(engine, factory, owner, safe=False)
    assert len(requests) == 2


def test_http_body_limit_and_external_header(provider, monkeypatch):
    engine, factory, owner, _, _, requests, outcomes = provider
    outcomes.append("echo")
    monkeypatch.setattr(settings, "ai_http_body_bytes", {"chat": 200})
    app = FastAPI()
    app.add_middleware(AiRequestContext)

    @app.post("/chat")
    async def chat(payload: dict):
        with factory() as db:
            identify_user(db.get(m.User, owner))
        target = CompletionTarget("compatible", "test-alternate")
        result = await engine.openai(target, [[SimpleNamespace(type="human", content=payload["text"])]])
        return {"answer": result.generations[0][0].text}

    with TestClient(app) as client:
        rejected = client.post("/chat", json={"text": "x" * 400})
        assert rejected.status_code == 413 and rejected.json()["detail"]["code"] == "ai_request_too_large"
        chunks = (item for item in (b'{"text":"', b'x' * 400, b'"}'))
        streamed = client.post("/chat", content=chunks, headers={"Content-Type": "application/json"})
        assert streamed.status_code == 413
        accepted = client.post("/chat", json={"text": "Question"})
    assert accepted.status_code == 200 and accepted.headers["x-ai-external"] == "1"
    assert "secret-" not in accepted.text and "@example" not in accepted.text
    assert len(requests) == 1


def test_circuit_and_configured_external_fallback(provider, monkeypatch):
    engine, factory, owner, _, _, requests, outcomes = provider
    monkeypatch.setattr(settings, "ai_circuit_failures", 1)
    monkeypatch.setattr(settings, "ai_fallback_models", {"chat": ["compatible:test-alternate"]})
    outcomes.extend([503, 200, 200])
    model_call(engine, factory, owner, "openai")
    model_call(engine, factory, owner, "openai")
    assert [request.url.host for request in requests] == ["api.openai.com", "second.example.test", "second.example.test"]


def test_local_transport_failure_can_fall_back_to_compatible(provider, monkeypatch):
    engine, factory, owner, _, records, requests, outcomes = provider
    monkeypatch.setattr(settings, "ai_fallback_models", {"chat": ["compatible:test-alternate"]})
    outcomes.append(200)

    def unavailable(_):
        raise httpx.ConnectError("fake local unavailable")

    with factory() as db, ai_scope("chat", new_request=True):
        identify_user(db.get(m.User, owner))
        result = engine.ollama_sync({"model": settings.ollama_model, "prompt": "lesson",
                                     "options": {"num_predict": 50}}, unavailable)
    assert "Public" in result["message"]["content"]
    assert len(requests) == 1 and [row["provider"] for row in records] == ["ollama", "compatible"]


def test_validation_does_not_return_rejected_values():
    from fastapi.exceptions import RequestValidationError
    from app.main import validation_error_handler

    failure = RequestValidationError([{"loc": ("body", "provider_key"), "type": "extra_forbidden",
                                       "msg": "Extra inputs are not permitted", "input": "secret-rejected-value"}])
    response = asyncio.run(validation_error_handler(None, failure))
    assert response.status_code == 422 and b"secret-rejected-value" not in response.body


def test_atomic_budget_and_local_fallback(provider, monkeypatch):
    engine, factory, owner, _, _, requests, outcomes = provider
    monkeypatch.setattr(settings, "ai_monthly_budget_microusd", 100)
    barrier = Barrier(8)

    def reserve(_):
        barrier.wait(10)
        try:
            ai_operations.before_call(factory, "chat", reserved=30)
            return True
        except AiPolicyError as error:
            assert error.detail["code"] == "ai_system_budget_exhausted"
            return False

    with ThreadPoolExecutor(max_workers=8) as pool:
        assert sum(pool.map(reserve, range(8))) == 3
    app = FastAPI()
    app.add_middleware(AiRequestContext)

    @app.get("/chat")
    def route():
        try:
            model_call(engine, factory, owner)
        except AiPolicyError as error:
            return {"source": "bank", "code": use_fallback(error)}
        pytest.fail("budget should stop the paid request")

    with TestClient(app) as client:
        response = client.get("/chat")
    assert response.json() == {"source": "bank", "code": "ai_system_budget_exhausted"}
    assert response.headers["x-ai-fallback"] == "ai_system_budget_exhausted"
    assert not requests and not outcomes
    with factory() as db:
        assert ai_operations.budget_status(db, ai_usage.local_day())["alert_thresholds_reached"] == [50, 80]


def test_emergency_admin_and_audit(fixture):
    _, factory, _, _, (admin, learner, _) = fixture
    app = FastAPI()
    app.include_router(admin_ai.router)

    def db_override():
        with factory() as db:
            yield db

    app.dependency_overrides[get_db] = db_override
    path = "/api/admin/ai/operations/emergency"
    with TestClient(app) as client:
        body = {"disabled": False, "disabled_features": ["chat"], "confirm": True}
        assert client.put(path, headers=learner, json=body).status_code == 403
        assert client.put(path, headers=admin, json={**body, "confirm": False}).status_code == 422
        assert client.put(path, headers=admin, json=body).status_code == 200
        with pytest.raises(AiPolicyError, match="ai_emergency_disabled"):
            ai_operations.before_call(factory, "chat")
        ai_operations.before_call(factory, "dictionary")
        assert client.put(path, headers=admin, json={**body, "disabled": True}).status_code == 200
        with pytest.raises(AiPolicyError, match="ai_emergency_disabled"):
            ai_operations.before_call(factory, "dictionary")
        assert client.get("/api/admin/ai/operations", headers=admin).status_code == 200
    with factory() as db:
        assert len(db.scalars(sa.select(m.AdminAction).where(m.AdminAction.action == "ai_emergency_changed")).all()) == 2


def test_public_cache_does_not_cache_private_requests(provider):
    engine, factory, owner, _, records, requests, outcomes = provider
    outcomes.extend([200, 200, 200])
    target = CompletionTarget("compatible", "test-alternate")
    messages = [[SimpleNamespace(type="human", content="Curated library text")]]
    with factory() as db, ai_scope("listening", new_request=True):
        identify_user(db.get(m.User, owner))
        with local_only(False, public_cache=True):
            asyncio.run(engine.openai(target, messages))
            asyncio.run(engine.openai(target, messages))
        asyncio.run(engine.openai(target, messages))
        asyncio.run(engine.openai(target, messages))
    assert len(requests) == 3 and sum(row["cache_hit"] for row in records) == 1


def test_new_account_limit(fixture, monkeypatch):
    _, factory, _, (_, owner, _), _ = fixture
    monkeypatch.setattr(settings, "ai_quota_mode", "enforce")
    monkeypatch.setattr(settings, "ai_new_user_quota_tokens", 100)
    with factory.begin() as db:
        user = db.get(m.User, owner)
        user.created_at = ai_quota.now_utc() - timedelta(minutes=5)
    call = ai_quota.ModelCall("ollama", settings.ollama_model, "text", 90)
    with pytest.raises(AiPolicyError, match="ai_token_quota_exhausted"):
        ai_quota.admit(factory, ai_gateway.Actor(owner), "chat", call)


def test_auth_windows_and_migration_idempotence(fixture, monkeypatch):
    _, factory, _, _, _ = fixture
    request = SimpleNamespace(client=SimpleNamespace(host="192.0.2.100"))
    new_address = SimpleNamespace(client=SimpleNamespace(host="192.0.2.101"))
    monkeypatch.setattr(settings, "auth_account_limit", 1)
    monkeypatch.setattr(settings, "auth_address_limit", 2)
    with factory() as db:
        auth_throttle.apply(db, request, "login", "person@example.test")
        with pytest.raises(auth.HTTPException):
            auth_throttle.apply(db, new_address, "login", "PERSON@example.test")
        assert auth_throttle.account_windows(db, "person@example.test")[0]["attempts"] == 1
        auth_throttle.apply(db, request, "login", "second@example.test")
        with pytest.raises(auth.HTTPException, match="auth_attempt_rate_limited"):
            auth_throttle.apply(db, request, "login", "third@example.test")
        auth_throttle.account_windows(db, "person@example.test", remove=True)
        assert not auth_throttle.account_windows(db, "person@example.test")
    path = Path(__file__).parents[1] / "alembic/versions/0048_ai_operations.py"
    spec = spec_from_file_location("operations_revision", path)
    revision = module_from_spec(spec)
    spec.loader.exec_module(revision)
    assert revision.down_revision == "0047"
    engine = sa.create_engine("sqlite://")
    with engine.begin() as db, Operations.context(MigrationContext.configure(db)):
        db.exec_driver_sql("CREATE TABLE ai_usage_events (id INTEGER PRIMARY KEY)")
        db.exec_driver_sql("INSERT INTO ai_usage_events VALUES (18)")
        db.exec_driver_sql("CREATE TABLE ai_usage_daily (id INTEGER PRIMARY KEY)")
        revision.upgrade()
        revision.upgrade()
        assert db.exec_driver_sql("SELECT id, cache_hit, estimated_cost_microusd FROM ai_usage_events").one() == (18, 0, None)
    engine.dispose()
