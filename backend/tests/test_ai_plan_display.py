from datetime import datetime, timedelta, timezone

from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.core.config import settings
from app.models.database import User
from app.services import ai_quota as quota
from app.services.ai_gateway import AiGateway, AiRequestContext, identify_user
from test_ai_packages import effective, fixture  # noqa: F401
from test_ai_quota import configure


def test_server_warning_threshold_calendar_and_owner_scope(fixture, monkeypatch):
    factory, clock, learner, other, client, headers = configure(
        fixture, monkeypatch, daily_tokens=100, monthly_tokens=110, allowed_features=["chat"],
    )
    clock[0] = datetime(2026, 8, 31, 16, 58, tzinfo=timezone.utc)
    day = quota.calendar(clock[0])[0]
    with factory.begin() as db:
        quota.add_entry(db, learner.user_id, day - timedelta(days=1), clock[0], "chat", "baseline", 22)
        quota.add_entry(db, learner.user_id, day, clock[0], "chat", "baseline", 79)
        quota.add_entry(db, other.user_id, day, clock[0], "chat", "baseline", 1000)

    before = effective(client, headers)
    assert before["quota_warning_percent"] == 80
    assert before["quota_alerts"] == [
        {"period": "month", "level": "near", "reset_at": "2026-09-01T00:00:00+07:00"},
    ]
    assert before["allowed_features"] == ["chat"]
    assert before["quota_usage"] == {"today_tokens": 79, "month_tokens": 101}
    with factory.begin() as db:
        quota.add_entry(db, learner.user_id, day, clock[0], "chat", "baseline", 1)
    assert effective(client, headers)["quota_alerts"][0]["level"] == "near"
    with factory.begin() as db:
        quota.add_entry(db, learner.user_id, day, clock[0], "chat", "baseline", 20)
    assert [row["level"] for row in effective(client, headers)["quota_alerts"]] == ["exhausted", "exhausted"]
    monkeypatch.setattr(settings, "ai_quota_mode", "observe")
    assert effective(client, headers)["quota_alerts"] == []
    monkeypatch.setattr(settings, "ai_quota_mode", "enforce")
    clock[0] += timedelta(minutes=2)
    assert effective(client, headers)["quota_alerts"] == []


def test_system_and_non_model_requests_do_not_send_usage_refresh_header(fixture, monkeypatch):
    factory, _, learner, _, _, _ = configure(fixture, monkeypatch)
    gateway = AiGateway()
    gateway.quota_factory = factory
    app = FastAPI()
    app.add_middleware(AiRequestContext)

    @app.get("/example")
    def example(signed_in: bool, model: bool):
        if signed_in:
            with factory() as db:
                identify_user(db.get(User, learner.user_id))
        if model:
            gateway.ollama_sync({"model": settings.ollama_model, "prompt": "example"},
                                lambda _: {"response": "ok", "prompt_eval_count": 1, "eval_count": 1},
                                feature="chat")
        return {"ok": True}

    with TestClient(app) as client:
        assert "x-ai-usage-changed" not in client.get("/example?signed_in=true&model=false").headers
        assert "x-ai-usage-changed" not in client.get("/example?signed_in=false&model=true").headers
        response = client.get("/example?signed_in=true&model=true")
        assert response.json() == {"ok": True}
        assert response.headers["x-ai-usage-changed"] == "1"
