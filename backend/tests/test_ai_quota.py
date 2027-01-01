from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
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

from app.core.config import settings
from app.models import database as m
from app.services import ai_quota as quota
from app.services.ai_gateway import Actor, AiGateway, AiRequestContext, Result, ai_scope, identify_user, use_fallback
from test_ai_packages import assign, create_plan, effective, fixture  # noqa: F401


def configure(fixture, monkeypatch, mode="enforce", **limits):
    client, factory, clock, (_, first, second), (admin, user, _) = fixture
    monkeypatch.setattr(quota, "now_utc", lambda: clock[0])
    monkeypatch.setattr(settings, "ai_quota_mode", mode)
    monkeypatch.setattr(settings, "app_timezone", "Asia/Ho_Chi_Minh")
    create_plan(client, admin, config=limits)
    assert assign(client, admin, [first]).status_code == 200
    return factory, clock, Actor(first), Actor(second), client, user


def sample():
    return quota.ModelCall("ollama", settings.ollama_model, "unique private input", 20)


@pytest.mark.parametrize("mode", ["off", "observe", "enforce"])
def test_modes_and_error_contract(fixture, monkeypatch, mode):
    factory, _, user, other, _, _ = configure(fixture, monkeypatch, mode, allowed_features=[])
    if mode == "enforce":
        with pytest.raises(quota.AiPolicyError) as denied:
            quota.admit(factory, user, "chat", sample())
        assert denied.value.status_code == 403
        assert denied.value.detail == {
            "code": "ai_feature_unavailable", "package": {"code": "standard", "version": 1},
            "limit": None, "used": None, "reset_at": None,
        }
    else:
        assert quota.admit(factory, user, "chat", sample()).call == sample()
    assert quota.admit(factory, other, "chat", sample()).call == sample()
    with factory() as db:
        record = db.scalar(sa.select(m.AiQuotaEntry).where(m.AiQuotaEntry.user_id == user.user_id))
        assert record.violation == (None if mode == "off" else "ai_feature_unavailable")
        assert record.kind == ("denied" if mode == "enforce" else "call")
        assert "unique private input" not in str(vars(record))


def test_concurrent_reservations_reconciliation_and_isolation(fixture, monkeypatch):
    call = sample()
    factory, _, actor, other, client, headers = configure(
        fixture, monkeypatch, daily_tokens=call.upper_bound * 3,
    )
    barrier = Barrier(12)

    def send(_):
        barrier.wait(timeout=10)
        try:
            return quota.admit(factory, actor, "chat", call)
        except quota.AiPolicyError as error:
            assert error.status_code == 429 and error.detail["limit"]["kind"] == "daily_tokens"
            return None

    with ThreadPoolExecutor(max_workers=12) as pool:
        accepted = [record for record in pool.map(send, range(12)) if record]
    assert len(accepted) == 3
    assert quota.admit(factory, other, "chat", call)
    assert effective(client, headers)["quota_usage"]["today_tokens"] == call.upper_bound * 3
    quota.settle(factory, accepted[0], Result(input_tokens=2, output_tokens=3), succeeded=True)
    quota.settle(factory, accepted[0], Result(input_tokens=200, output_tokens=300), succeeded=True)
    quota.settle(factory, accepted[1], Result(input_tokens=5, output_tokens=3), succeeded=True)
    assert effective(client, headers)["quota_usage"]["today_tokens"] == call.upper_bound + 13
    assert quota.admit(factory, actor, "chat", call)


def test_local_calendar_and_rolling_rate(fixture, monkeypatch):
    call = sample()
    factory, clock, actor, _, _, _ = configure(
        fixture, monkeypatch, daily_tokens=call.upper_bound, monthly_tokens=call.upper_bound * 2, requests_per_minute=1,
    )
    clock[0] = datetime(2026, 8, 30, 16, 59, 30, tzinfo=timezone.utc)
    quota.admit(factory, actor, "chat", call)
    with pytest.raises(quota.AiPolicyError) as denied:
        quota.admit(factory, actor, "chat", call)
    assert denied.value.headers == {"Retry-After": "60"}
    assert denied.value.detail["code"] == "ai_request_rate_exceeded"
    clock[0] += timedelta(minutes=1)
    quota.admit(factory, actor, "chat", call)
    clock[0] += timedelta(minutes=1)
    with pytest.raises(quota.AiPolicyError) as denied:
        quota.admit(factory, actor, "chat", call)
    assert denied.value.detail["reset_at"] == "2026-09-01T00:00:00+07:00"
    assert denied.value.detail["limit"]["kind"] == "daily_tokens"
    with factory.begin() as db:
        db.query(m.AiQuotaEntry).filter_by(user_id=actor.user_id, kind="call", day=clock[0].astimezone(
            quota.ZoneInfo(settings.app_timezone)).date()).update({"charged_tokens": 1})
        db.query(m.AiQuotaEntry).filter(m.AiQuotaEntry.user_id == actor.user_id, m.AiQuotaEntry.kind == "call",
                                      m.AiQuotaEntry.charged_tokens > 1).update({"charged_tokens": call.upper_bound * 2})
    # A zero-output embedding lets the daily check pass while the monthly check still fails.
    with pytest.raises(quota.AiPolicyError) as denied:
        quota.admit(factory, actor, "chat", quota.ModelCall("ollama", "nomic-embed-text", "x", 0, embedding=True))
    assert denied.value.detail["limit"]["kind"] == "monthly_tokens"
    clock[0] = datetime(2026, 8, 31, 17, tzinfo=timezone.utc)
    quota.admit(factory, actor, "chat", call)


@pytest.mark.parametrize("mode, sent_model", [("off", "original"), ("observe", "original"), ("enforce", "alternative")])
def test_provider_payload_and_tokens(fixture, monkeypatch, mode, sent_model):
    monkeypatch.setattr(settings, "ai_package_ollama_models", "alternative")
    factory, _, actor, _, _, _ = configure(fixture, monkeypatch, mode, max_tokens_per_request=110,
        on_request_too_large="truncate", models_by_feature={"chat": {"provider": "ollama", "model": "alternative"}})
    gateway = AiGateway()
    gateway.quota_factory = factory
    seen = []
    measured = []
    gateway.sink = measured.append

    def respond(request):
        import json
        seen.append(json.loads(request.content))
        return httpx.Response(200, json={"response": "unique private answer", "prompt_eval_count": 17, "eval_count": 3})

    original = "こんにちは" * 10
    with factory() as db, ai_scope("chat", new_request=True), httpx.Client(transport=httpx.MockTransport(respond)) as client:
        identify_user(db.get(m.User, actor.user_id))
        assert gateway.ollama_http(client, "http://example.test", {
            "model": "original", "prompt": original, "options": {"num_predict": 15},
        })["response"] == "unique private answer"
    assert seen[0]["model"] == sent_model
    if mode == "enforce":
        assert seen[0]["prompt"] != original and seen[0]["options"]["num_predict"] >= 1
    else:
        assert seen[0]["prompt"] == original and seen[0]["options"]["num_predict"] == 15
    assert measured[0]["input_tokens"] == 17 and measured[0]["output_tokens"] == 3
    with factory() as db:
        row = db.scalar(sa.select(m.AiQuotaEntry).where(m.AiQuotaEntry.user_id == actor.user_id))
        assert row.settled and row.charged_tokens == 20
        assert "unique private answer" not in str(vars(row))


def test_fallback_header_and_unavailable_database(fixture, monkeypatch):
    factory, _, actor, _, _, _ = configure(fixture, monkeypatch)
    with factory.begin() as db:
        db.get(m.User, actor.user_id).ai_locked = True
    gateway = AiGateway()
    gateway.quota_factory = factory
    app = FastAPI()
    app.add_middleware(AiRequestContext)

    @app.get("/chat")
    def chat(fallback: bool = False):
        with factory() as db:
            identify_user(db.get(m.User, actor.user_id))
        try:
            gateway.prepare("ollama", settings.ollama_model, "prompt", 80)
        except quota.AiPolicyError as error:
            if not fallback:
                raise
            use_fallback(error)
        return {"answer": "bank"}

    with TestClient(app) as client:
        error = client.get("/chat")
        assert error.status_code == 403
        assert error.json()["detail"]["code"] == "ai_access_locked"
        local = client.get("/chat?fallback=true")
        assert local.json() == {"answer": "bank"} and local.headers["x-ai-fallback"] == "ai_access_locked"

    def unavailable():
        raise sa.exc.OperationalError("secret", {}, ValueError("secret"))

    gateway.quota_factory = unavailable
    with ai_scope("chat", new_request=True):
        identify_user(SimpleNamespace(id=actor.user_id, created_at=None))
        with pytest.raises(quota.AiPolicyError) as error:
            gateway.prepare("ollama", settings.ollama_model, "prompt", 80)
        assert error.value.status_code == 503 and "secret" not in str(error.value.detail)
        monkeypatch.setattr(settings, "ai_quota_mode", "observe")
        assert gateway.prepare("ollama", settings.ollama_model, "prompt", 80).entry_id is None
    with ai_scope("chat", system=True):
        assert gateway.prepare("ollama", settings.ollama_model, "prompt", 80).entry_id is None


def test_route_to_openai_keeps_ollama_contract(fixture, monkeypatch):
    from app.services import ai_gateway, ai_operations
    monkeypatch.setattr(settings, "openai_model", "fake-chat")
    monkeypatch.setattr(settings, "ai_external_features", ["chat"])
    monkeypatch.setattr(ai_operations, "get_rate", lambda *_: (1, 1))
    factory, _, actor, _, _, _ = configure(fixture, monkeypatch,
        models_by_feature={"chat": {"provider": "openai", "model": "fake-chat"}})
    gateway = AiGateway()
    gateway.quota_factory = factory
    recorded = []
    gateway.sink = recorded.append

    def generate(self, payload, timeout):
        assert self.provider == "openai"
        assert payload["messages"][0]["content"] == "system instructions"
        assert payload["options"]["num_predict"] == 55
        assert payload["format"] == "json" and payload["model"] == "fake-chat"
        return {"message": {"content": "{}"}, "prompt_eval_count": 8, "eval_count": 2}

    monkeypatch.setattr(ai_gateway.CompatibleAdapter, "send", generate)
    with factory() as db, ai_scope("chat", new_request=True):
        identify_user(db.get(m.User, actor.user_id))
        response = gateway.ollama_sync({
            "model": "original", "messages": [{"role": "system", "content": "system instructions"},
                                             {"role": "user", "content": "input"}],
            "options": {"num_predict": 55}, "format": "json",
        }, lambda _: pytest.fail("unexpected Ollama call"))
    assert response["message"]["content"] == "{}"
    assert [(item["provider"], item["input_tokens"], item["output_tokens"]) for item in recorded] == [("openai", 8, 2)]


def test_migration_seeds_month_once():
    path = Path(__file__).parents[1] / "alembic/versions/0047_ai_quota.py"
    spec = spec_from_file_location("quota_revision", path)
    revision = module_from_spec(spec)
    spec.loader.exec_module(revision)
    assert revision.down_revision == "0046"
    engine = sa.create_engine("sqlite://")
    day = datetime.now(quota.ZoneInfo(settings.app_timezone)).date()
    with engine.begin() as db, Operations.context(MigrationContext.configure(db)):
        db.exec_driver_sql("CREATE TABLE users (id INTEGER PRIMARY KEY)")
        db.exec_driver_sql("INSERT INTO users VALUES (5)")
        db.exec_driver_sql("CREATE TABLE ai_usage_daily (user_id INTEGER, day DATE, input_tokens INTEGER, output_tokens INTEGER)")
        db.execute(sa.text("INSERT INTO ai_usage_daily VALUES (5, :day, 30, 12), (NULL, :day, 90, 1)"), {"day": day})
        revision.upgrade()
        revision.upgrade()
        assert db.exec_driver_sql("SELECT kind, charged_tokens FROM ai_quota_entries ORDER BY kind").all() == [
            ("baseline", 42), ("epoch", 0),
        ]
    engine.dispose()


def test_independent_input_and_output_limits(fixture, monkeypatch):
    factory, _, user, *_ = configure(fixture, monkeypatch, max_input_tokens=90, max_output_tokens=9)
    original = sample()
    assert quota.admit(factory, user, "chat", original).call.output == 9
    with pytest.raises(quota.AiPolicyError) as rejected:
        quota.admit(factory, user, "chat", quota.ModelCall(original.provider, original.model, "x" * 27, 1))
    assert rejected.value.detail["limit"] == {"kind": "max_input_tokens", "value": 90}
    monkeypatch.setattr(settings, "ai_quota_mode", "observe")
    assert quota.admit(factory, user, "chat", original).call.output == original.output
