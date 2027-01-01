from datetime import timedelta
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import FastAPI
from fastapi.testclient import TestClient

from app.api import admin_ai, admin_ai_packages, admin_auth, auth
from app.core.auth import AI_ADMIN_EMAIL, create_access_token, get_password_hash
from app.core.database import get_db
from app.core.config import settings
from app.models import database as m
from app.services import ai_packages, ai_quota, ai_usage
from app.services.auth_sessions import digest
from app.services.ai_gateway import Actor
from test_ai_packages import assign, create_plan, fixture  # noqa: F401


ROOT = "/api/admin/ai"


@pytest.fixture
def console(fixture):
    _, factory, clock, ids, headers = fixture
    app = FastAPI()

    def database():
        with factory() as db:
            yield db

    app.dependency_overrides[get_db] = database
    app.include_router(admin_ai.router)
    app.include_router(admin_ai_packages.router)
    app.include_router(admin_auth.router)
    app.include_router(auth.router, prefix="/api")
    with TestClient(app) as client:
        yield client, factory, clock, ids, headers


def test_server_role_permissions_last_admin_and_filtered_audit(console):
    client, _, _, (admin_id, learner_id, _), (admin, learner, _) = console
    reason = {"reason": "fixture", "confirm": True}
    def role(target):
        return f"{ROOT}/users/{target}/role"

    assert client.get("/api/auth/me", headers=learner).json()["role"] == "user"
    assert client.get("/api/auth/me", headers=admin).status_code == 401
    for path in ("/operations", "/audit", "/packages/default/versions/1/impact"):
        assert client.get(ROOT + path, headers=learner).status_code == 403
    assert client.put(role(learner_id), headers=learner, json={**reason, "role": "admin"}).status_code == 403
    assert client.put(role(admin_id), headers=admin, json={**reason, "role": "user"}).json()["detail"] == "last_admin_required"
    assert client.put(role(learner_id), headers=admin, json={**reason, "role": "admin", "confirm": False}).status_code == 422
    denied = client.put(role(learner_id), headers=admin, json={**reason, "role": "admin"})
    assert denied.status_code == 403 and denied.json()["detail"] == "admin_account_restricted"
    assert client.put(f"{ROOT}/users/{learner_id}/ai-lock", headers=admin,
                      json={**reason, "locked": True}).status_code == 200
    filtered = client.get(ROOT + "/audit", headers=admin, params={"actor_id": admin_id,
                          "action": "account_ai_lock_changed", "limit": 1}).json()
    assert not filtered["has_more"] and len(filtered["items"]) == 1
    item = filtered["items"][0]
    assert item["actor_id"] == admin_id and item["target_id"] == learner_id
    assert not item["before"]["ai_locked"] and item["after"]["ai_locked"]
    assert "@example.com" not in str(item)


def test_dedicated_admin_login_logout_and_exact_account(console):
    client, factory, _, (admin_id, learner_id, _), _ = console
    password = "fixture-admin-password"
    hashed = get_password_hash(password)
    with factory.begin() as db:
        db.get(m.User, admin_id).hashed_password = hashed
        learner = db.get(m.User, learner_id)
        learner.hashed_password, learner.role = hashed, "admin"
        other_email = learner.email
        expiry = ai_quota.now_utc() + timedelta(days=1)
        db.add(m.AuthSession(id="legacy-study", user_id=admin_id, refresh_hash=digest("old-secret"),
                             expires_at=expiry, revoked=False))

    form = {"email": AI_ADMIN_EMAIL, "password": password}
    login_path = ROOT + "/auth/login"
    assert client.post(login_path, json={**form, "email": other_email}).status_code == 401
    assert client.post(login_path, json={**form, "password": "wrong password"}).status_code == 401
    duplicate = client.post("/api/auth/register", json={"email": AI_ADMIN_EMAIL.upper(), "username": "duplicate", "password": password})
    assert duplicate.status_code == 400
    blocked = client.post("/api/auth/login", json=form)
    assert blocked.status_code == 403 and blocked.json()["detail"] == "admin_learning_disabled"
    old = {"Authorization": "Bearer " + create_access_token({"sub": AI_ADMIN_EMAIL, "sid": "legacy-study"})}
    assert client.get("/api/auth/me", headers=old).status_code == 403
    assert client.post("/api/auth/refresh", json={"refresh_token": "legacy-study.old-secret"}).status_code == 403
    learning = client.post("/api/auth/login", json={**form, "email": other_email}).json()
    learner_header = {"Authorization": "Bearer " + learning["access_token"]}
    assert client.get("/api/auth/me", headers=learner_header).status_code == 200
    assert client.get(ROOT + "/operations", headers=learner_header).status_code == 403
    for email in (AI_ADMIN_EMAIL, other_email):
        legacy = {"Authorization": "Bearer " + create_access_token({"sub": email, "role": "admin"})}
        assert client.get(ROOT + "/operations", headers=legacy).status_code == 403
    login = client.post(login_path, json=form)
    assert login.status_code == 200 and login.headers["Cache-Control"] == "no-store"
    assert "refresh_token" not in login.json()
    auth_header = {"Authorization": "Bearer " + login.json()["access_token"]}
    assert client.get(ROOT + "/auth/me", headers=auth_header).json() == {"id": admin_id}
    assert client.get(ROOT + "/operations", headers=auth_header).status_code == 200
    assert client.get(ROOT + "/users", headers=auth_header, params={"q": AI_ADMIN_EMAIL}).json()["items"] == []
    assert client.get(f"{ROOT}/users/{admin_id}/usage", headers=auth_header).status_code == 404
    assert client.get("/api/auth/me", headers=auth_header).status_code == 401
    assert client.post(ROOT + "/auth/logout", headers=auth_header).status_code == 204
    assert client.get(ROOT + "/operations", headers=auth_header).status_code == 401
    assert client.get("/api/auth/me", headers=learner_header).status_code == 200


def test_mode_and_emergency_use_server_state(console, monkeypatch):
    client, factory, _, (_, learner_id, _), (admin, learner, _) = console
    monkeypatch.setattr(settings, "ai_quota_mode", "observe")
    path = ROOT + "/operations/quota-mode"
    change = {"mode": "enforce", "confirm": True}
    assert client.put(path, headers=learner, json=change).status_code == 403
    assert client.put(path, headers=admin, json={**change, "confirm": False}).status_code == 422
    assert client.put(path, headers=admin, json=change).status_code == 200
    assert client.get(ROOT + "/operations", headers=admin).json()["quota_mode"] == "enforce"
    endpoint = f"{ROOT}/users/{learner_id}/ai-lock"
    assert client.put(endpoint, headers=admin, json={"locked": True, "reason": "test", "confirm": True}).status_code == 200
    call = ai_quota.ModelCall("ollama", settings.ollama_model, "test", 5)
    with pytest.raises(ai_quota.AiPolicyError, match="ai_access_locked"):
        ai_quota.admit(factory, Actor(learner_id), "chat", call)
    assert client.put(path, headers=admin, json={"mode": "off", "confirm": True}).status_code == 200
    assert ai_quota.admit(factory, Actor(learner_id), "chat", call)
    assert settings.ai_quota_mode == "observe"
    assert client.put(ROOT + "/operations/emergency", headers=admin,
                      json={"disabled": True, "disabled_features": [], "confirm": True}).status_code == 200
    operations = client.get(ROOT + "/operations", headers=admin).json()
    assert operations["quota_mode"] == "off" and operations["controls"]["disabled"]


def test_impact_preview_accounts_for_pins_and_schedule_without_mutating(console):
    client, factory, clock, (_, learner_id, other_id), (admin, _, _) = console
    path = create_plan(client, admin)
    assert assign(client, admin, [learner_id], pinned_version=1).status_code == 200
    assert assign(client, admin, [other_id]).status_code == 200
    payload = {"copy_from": 1, "configuration": {"monthly_tokens": 800}}
    assert client.post(path + "/versions", headers=admin, json=payload).status_code == 201
    preview = path + "/versions/2/impact"
    assert client.get(preview, headers=admin).json()["users_affected"] == 1
    future = clock[0] + timedelta(hours=3)
    outcome = client.get(preview, headers=admin, params={"effective_at": future.isoformat()}).json()
    assert outcome["users_affected"] == 1 and outcome["at"] == future.isoformat()
    with factory() as db:
        assert db.get(m.AiPackageVersion, ("standard", 2)).effective_at is None
        assert ai_packages.effective_counts(db) == {("standard", 1): 2}
    assert client.post(path + "/versions/2/activate", headers=admin,
                       json={"confirm": True, "effective_at": future.isoformat()}).status_code == 200
    clock[0] = future
    assert client.get(path + "/versions", headers=admin).json()["package"]["active_version"] == 2


def test_usage_history_contains_only_metadata_and_filters_users(console):
    client, factory, _, (_, learner_id, _), (admin, _, _) = console
    now = ai_quota.now_utc()
    with factory() as db:
        ai_usage.persist(db, {"user_id": learner_id, "started_at": now, "feature": "chat", "provider": "ollama",
                              "model": "test", "input_tokens": 25, "output_tokens": 15, "estimated": False,
                              "duration_ms": 20, "outcome": "success", "error_type": None})
    overview = client.get(ROOT + "/overview", headers=admin).json()
    assert (overview["today_tokens"], overview["month_tokens"]) == (40, 40)
    users = client.get(ROOT + "/users", headers=admin, params={"q": "package-1", "role": "user", "limit": 1}).json()
    assert len(users["items"]) == 1 and users["items"][0]["id"] == learner_id
    assert users["items"][0]["package"]["code"] == "default"
    assert "***@" in users["items"][0]["email"]
    data = client.get(f"{ROOT}/users/{learner_id}/usage", headers=admin).json()
    assert data["by_day"][0]["total_tokens"] == data["by_feature"][0]["total_tokens"] == 40
    assert data["items"][0]["model"] == "test" and "question" not in data["items"][0] and "answer" not in data["items"][0]


def test_revision_0049_is_repeatable_and_keeps_state():
    path = Path(__file__).parents[1] / "alembic/versions/0049_ai_console.py"
    spec = spec_from_file_location("console_migration", path)
    migration = module_from_spec(spec)
    spec.loader.exec_module(migration)
    assert migration.down_revision == "0048"
    with sa.create_engine("sqlite://").begin() as db, Operations.context(MigrationContext.configure(db)):
        db.exec_driver_sql("CREATE TABLE ai_operations_state (id INTEGER PRIMARY KEY, disabled BOOLEAN)")
        db.exec_driver_sql("INSERT INTO ai_operations_state VALUES (1, 1)")
        migration.upgrade()
        db.exec_driver_sql("UPDATE ai_operations_state SET quota_mode = 'enforce'")
        migration.upgrade()
        assert db.exec_driver_sql("SELECT disabled, quota_mode FROM ai_operations_state").one() == (1, "enforce")
