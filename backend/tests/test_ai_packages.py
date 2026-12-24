from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from importlib.util import module_from_spec, spec_from_file_location
from pathlib import Path
from threading import Barrier

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import FastAPI
from fastapi.testclient import TestClient
from sqlalchemy.orm import sessionmaker

from app.api import admin_ai_packages, ai_plans, auth, chat
from app.core.auth import AI_ADMIN_EMAIL, create_access_token
from app.core.config import settings
from app.core.database import Base, get_db
from app.models import database as m
from app.services import ai_packages as plans, ai_usage
from app.services.auth_sessions import start_admin_session


ADMIN = "/api/admin/ai"
PACKAGE = f"{ADMIN}/packages"


def migration():
    path = Path(__file__).parents[1] / "alembic/versions/0046_ai_packages.py"
    spec = spec_from_file_location("package_revision", path)
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def fixture(tmp_path, monkeypatch):
    engine = sa.create_engine(f"sqlite:///{tmp_path / 'packages.sqlite'}")

    @sa.event.listens_for(engine, "connect")
    def standard_sqlite(conn, _):
        conn.create_function("char_length", 1, len)

    Base.metadata.create_all(engine)
    with engine.begin() as conn, Operations.context(MigrationContext.configure(conn)):
        migration().upgrade()
    factory = sessionmaker(engine, autoflush=False)
    with factory.begin() as db:
        users = [m.User(email=AI_ADMIN_EMAIL if i == 0 else f"package-{i}@example.com", username=f"package-{i}", hashed_password="test",
                        role="admin" if i == 0 else "user") for i in range(3)]
        db.add_all(users)
        db.flush()
        ids = [user.id for user in users]
        headers = [{"Authorization": "Bearer " + create_access_token({"sub": user.email, "role": "admin"})}
                   for user in users]
    with factory() as db:
        headers[0] = {"Authorization": "Bearer " + start_admin_session(db, db.get(m.User, ids[0]))["access_token"]}

    def database():
        with factory() as db:
            yield db

    clock = [datetime(2026, 8, 12, 12, tzinfo=timezone.utc)]
    monkeypatch.setattr(plans, "utc_now", lambda: clock[0])
    app = FastAPI()
    app.dependency_overrides[get_db] = database
    for router in (admin_ai_packages.router, ai_plans.router, auth.router):
        app.include_router(router)
    with TestClient(app) as client:
        yield client, factory, clock, ids, headers
    engine.dispose()


def create_plan(client, headers, code="standard", config=None):
    path = f"{PACKAGE}/{code}"
    result = client.post(PACKAGE, headers=headers, json={"code": code, "name": code.title()})
    assert result.status_code == 201, result.text
    result = client.post(f"{path}/versions", headers=headers, json={"configuration": config or {}})
    assert result.status_code == 201, result.text
    result = client.post(f"{path}/versions/1/activate", headers=headers, json={"confirm": True})
    assert result.status_code == 200, result.text
    return path


def effective(client, headers):
    response = client.get("/ai-plans/effective", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def assign(client, headers, ids, **fields):
    return client.post(f"{ADMIN}/package-assignments", headers=headers,
                       json={"user_ids": ids, "package_code": "standard", "confirm": True, "reason": "fixture", **fields})


def test_permissions_confirmation_validation_and_no_enforcement(fixture):
    client, _, _, (_, user_id, _), (admin, user, _) = fixture
    for method, suffix in [
        ("get", "/packages"), ("get", "/packages/default/versions"), ("get", "/packages/default/compare?left=1&right=1"),
        ("post", "/packages"), ("patch", "/packages/default"), ("put", "/packages/default/default"),
        ("post", "/packages/default/versions"), ("patch", "/packages/default/versions/1"),
        ("post", "/packages/default/versions/1/activate"), ("post", "/packages/default/versions/1/retire"),
        ("post", "/package-assignments"), ("put", f"/users/{user_id}/ai-overrides/daily_tokens"),
        ("post", f"/users/{user_id}/ai-overrides/daily_tokens/remove"), ("put", f"/users/{user_id}/ai-lock"),
    ]:
        assert client.request(method, f"{ADMIN}{suffix}", headers=user).status_code == 403
    assert client.get("/ai-plans/effective").status_code == 403
    assert client.get("/openapi.json").json()["paths"].get(PACKAGE) is None
    data = effective(client, user)
    assert data["package"]["code"] == "default" and set(data["limits"].values()) == {None}
    assert not data["enforcement_enabled"] and "models_by_feature" not in data
    path = create_plan(client, admin, config={"daily_tokens": 10, "allowed_features": []})
    for bad in ({"confirm": False}, {"confirm": 1}, {}):
        assert client.put(f"{path}/default", headers=admin, json=bad).status_code == 422
    for config in (
        {"daily_tokens": 0}, {"monthly_tokens": "100"}, {"allowed_features": ["unrecognized"]},
        {"models_by_feature": {"chat": {"provider": "ollama", "model": "not-configured"}}},
        {"models_by_feature": {"chat": {"provider": "whisper", "model": settings.whisper_model_size}}},
        {"models_by_feature": {"chat": {"provider": "openai", "model": "gpt-3.5-turbo", "api_key": "X"}}},
    ):
        result = client.post(f"{path}/versions", headers=admin, json={"configuration": config})
        assert result.status_code == 422 and "api_key" not in result.text
    assert assign(client, admin, [user_id, 99999]).status_code == 404
    assert effective(client, user)["package"]["code"] == "default"
    assert assign(client, admin, [user_id]).status_code == 200
    assert client.put(f"{ADMIN}/users/{user_id}/ai-lock", headers=admin,
                      json={"confirm": True, "locked": True, "reason": "fixture"}).status_code == 200
    data = effective(client, user)
    assert data["limits"]["daily_tokens"] == 10 and data["allowed_features"] == []
    assert data["ai_locked"] is True and data["enforcement_enabled"] is False
    assert client.put(f"{ADMIN}/users/1/ai-lock", headers=admin,
                      json={"confirm": True, "locked": True, "reason": "fixture"}).status_code == 409
    assert client.put(f"{ADMIN}/users/{user_id}/ai-lock", headers=admin,
                      json={"confirm": True, "locked": False, "reason": "fixture"}).status_code == 200
    assert effective(client, user)["ai_locked"] is False


def test_scheduling_immutability_and_rollback(fixture):
    client, factory, clock, (_, pinned_id, follower_id), (admin, pinned, follower) = fixture
    path = create_plan(client, admin, config={"daily_tokens": 100, "monthly_tokens": 1000})
    assert assign(client, admin, [pinned_id], pinned_version=1).status_code == 200
    assert assign(client, admin, [follower_id]).status_code == 200
    copy = client.post(f"{path}/versions", headers=admin, json={"copy_from": 1, "notes": "Next version"}).json()
    assert copy["configuration"]["daily_tokens"] == 100 and copy["number"] == 2
    changed = client.patch(f"{path}/versions/2", headers=admin, json={"configuration": {"daily_tokens": 200}})
    assert changed.status_code == 200 and changed.json()["configuration"]["monthly_tokens"] == 1000
    when = clock[0] + timedelta(hours=1)
    assert client.post(f"{path}/versions/2/activate", headers=admin,
                       json={"confirm": True, "effective_at": when.isoformat()}).status_code == 200
    assert client.patch(f"{path}/versions/2", headers=admin, json={"notes": "bad edit"}).status_code == 409
    assert effective(client, follower)["version"] == 1
    clock[0] = when
    assert effective(client, follower)["version"] == 2
    assert effective(client, pinned)["version"] == 1
    plans.run_due(factory)
    listed = client.get(f"{path}/versions", headers=admin).json()["items"]
    assert [(v["number"], v["state"], v["users_using"]) for v in listed] == [(2, "active", 1), (1, "retired", 1)]
    diff = client.get(f"{path}/compare?left=1&right=2", headers=admin).json()["differences"]
    assert {"field": "configuration.daily_tokens", "before": 100, "after": 200} in diff
    assert client.patch(f"{path}/versions/1", headers=admin, json={"notes": "bad edit"}).status_code == 409
    assert client.post(f"{path}/versions/1/activate", headers=admin, json={"confirm": True}).status_code == 200
    assert effective(client, follower)["limits"]["daily_tokens"] == 100
    assert client.post(f"{path}/versions/1/retire", headers=admin, json={"confirm": True}).status_code == 200
    assert effective(client, pinned)["package"]["code"] == "default"
    assert effective(client, follower)["package"]["code"] == "default"
    assert client.post(f"{path}/versions/1/activate", headers=admin, json={"confirm": True}).status_code == 200
    assert client.put(f"{path}/default", headers=admin, json={"confirm": True}).status_code == 200
    assert client.patch(path, headers=admin, json={"confirm": True, "enabled": False}).status_code == 409
    assert client.post(f"{path}/versions/1/retire", headers=admin, json={"confirm": True}).status_code == 409
    with factory() as db:
        scheduled = db.scalars(sa.select(m.AdminAction).where(m.AdminAction.source == "scheduler")).all()
        assert {row.action for row in scheduled} == {"ai_version_superseded", "ai_version_activated"}
        assert db.get(m.AiPackageVersion, ("standard", 1)).configuration["daily_tokens"] == 100


def test_scheduled_version_rechecks_model_configuration(fixture, monkeypatch):
    client, factory, clock, (_, user_id, _), (admin, user, _) = fixture
    path = create_plan(client, admin)
    assert assign(client, admin, [user_id]).status_code == 200
    monkeypatch.setattr(settings, "ai_package_ollama_models", "fixture-model")
    config = {"models_by_feature": {"chat": {"provider": "ollama", "model": "fixture-model"}}}
    assert client.post(f"{path}/versions", headers=admin, json={"configuration": config}).status_code == 201
    when = clock[0] + timedelta(hours=1)
    assert client.post(f"{path}/versions/2/activate", headers=admin,
                       json={"confirm": True, "effective_at": when.isoformat()}).status_code == 200
    monkeypatch.setattr(settings, "ai_package_ollama_models", "")
    clock[0] = when
    assert effective(client, user)["version"] == 1
    plans.run_due(factory)
    with factory() as db:
        assert db.get(m.AiPackageVersion, ("standard", 2)).state == "retired"
        assert db.scalar(sa.select(m.AdminAction).where(m.AdminAction.action == "ai_schedule_rejected")).actor_id is None


def test_assignment_windows_overrides_usage_and_reset(fixture, monkeypatch):
    client, factory, clock, (_, user_id, other_id), (admin, user, other) = fixture
    monkeypatch.setattr(settings, "app_timezone", "Asia/Ho_Chi_Minh")
    clock[0] = datetime(2026, 7, 31, 17, 30, tzinfo=timezone.utc)
    create_plan(client, admin, config={"daily_tokens": 100, "monthly_tokens": 1000})
    start = clock[0] + timedelta(hours=1)
    end = start + timedelta(hours=3)
    assert assign(client, admin, [user_id], starts_at=start.isoformat(), ends_at=end.isoformat()).status_code == 200
    assert effective(client, user)["package"]["code"] == "default"
    clock[0] = start
    override = f"{ADMIN}/users/{user_id}/ai-overrides/daily_tokens"
    expiry = start + timedelta(hours=1)
    assert client.put(override, headers=admin,
                      json={"confirm": True, "value": 250, "expires_at": expiry.isoformat(), "reason": "trial"}).status_code == 200
    assert effective(client, user)["limits"]["daily_tokens"] == 250
    assert effective(client, other)["limits"]["daily_tokens"] is None
    with factory.begin() as db:
        for day, count, owner in [(start.date(), 600, user_id), ((start+timedelta(days=1)).date(), 55, user_id),
                                  ((start+timedelta(days=1)).date(), 99, other_id)]:
            db.add(m.AiUsageDaily(day=day, owner_key=owner, user_id=owner, feature="chat", provider="ollama",
                                  model="test", calls=1, failures=0, timeouts=0, estimates=0,
                                  input_tokens=count, output_tokens=0))
    data = effective(client, user)
    assert data["usage"] == {"today_tokens": 55, "month_tokens": 55}
    assert data["reset_at"] == {"day": "2026-08-02T00:00:00+07:00", "month": "2026-09-01T00:00:00+07:00"}
    clock[0] = expiry
    assert effective(client, user)["limits"]["daily_tokens"] == 100
    assert client.post(f"{override}/remove", headers=admin, json={"confirm": True, "reason": "completed"}).json()["removed"]
    clock[0] = end
    assert effective(client, user)["package"]["code"] == "default"


def test_concurrent_versions_are_unique_and_activation_remains_single(fixture):
    client, _, _, _, (admin, _, _) = fixture
    path = create_plan(client, admin)
    barrier = Barrier(4, timeout=10)

    def create(index):
        barrier.wait()
        result = client.post(f"{path}/versions", headers=admin, json={"notes": f"concurrent {index}"})
        assert result.status_code == 201, result.text
        return result.json()["number"]

    with ThreadPoolExecutor(max_workers=4) as pool:
        assert sorted(pool.map(create, range(4))) == [2, 3, 4, 5]
    barrier = Barrier(4, timeout=10)

    def activate(number):
        barrier.wait()
        return client.post(f"{path}/versions/{number}/activate", headers=admin, json={"confirm": True}).status_code

    with ThreadPoolExecutor(max_workers=4) as pool:
        assert list(pool.map(activate, range(2, 6))) == [200] * 4
    data = client.get(f"{path}/versions", headers=admin).json()["items"]
    assert sum(row["state"] == "active" for row in data) == 1


def test_exports_and_deletion_remain_owner_scoped(fixture, monkeypatch):
    client, factory, _, (_, user_id, other_id), (admin, user, _) = fixture
    create_plan(client, admin)
    assert assign(client, admin, [user_id, other_id]).status_code == 200
    assert client.put(f"{ADMIN}/users/{user_id}/ai-overrides/monthly_tokens", headers=admin,
                      json={"confirm": True, "reason": "fixture", "value": 500}).status_code == 200
    from app.services.ai_quota import add_entry
    with factory.begin() as db:
        now = plans.utc_now()
        for account in (user_id, other_id):
            add_entry(db, account, now.date(), now, "chat", "call", 24)
    result = client.get("/auth/me/export", headers=user)
    assert result.status_code == 200, result.text
    exported = result.json()["ai_plans"]
    assert [row["user_id"] for row in exported["package_assignments"]] == [user_id]
    assert "assigned_by" not in exported["package_assignments"][0]
    assert exported["limit_overrides"][0]["value"] == 500
    assert [row["user_id"] for row in exported["quota_entries"]] == [user_id]
    archive = client.get("/auth/me/export/download", headers=user)
    assert archive.status_code == 200
    assert archive.json()["tables"]["ai_package_assignments"][0]["user_id"] == user_id
    assert [row["user_id"] for row in archive.json()["tables"]["ai_quota_entries"]] == [user_id]
    monkeypatch.setattr(chat.chroma_service, "delete_user", lambda _: None)
    assert client.delete("/auth/me", headers=user).status_code == 204
    with factory() as db:
        assert db.scalars(sa.select(m.AiPackageAssignment.user_id)).all() == [other_id]
        assert db.scalars(sa.select(m.AiQuotaEntry.user_id)).all() == [other_id]
        assert db.get(m.AiPackageLimitOverride, (user_id, "monthly_tokens")) is None
        event = db.scalar(sa.select(m.AdminAction).where(m.AdminAction.action == "ai_override_set",
                                                       m.AdminAction.target_id.is_(None)))
        assert event is not None and "user_id" not in event.after and "created_by" not in event.after


def test_migration_repeat_and_db_immutability():
    revision = migration()
    assert revision.down_revision == "0045"
    engine = sa.create_engine("sqlite://")
    with engine.begin() as conn:
        conn.exec_driver_sql("CREATE TABLE users (id INTEGER PRIMARY KEY)")
        conn.exec_driver_sql("INSERT INTO users VALUES (5)")
        with Operations.context(MigrationContext.configure(conn)):
            revision.upgrade()
            revision.upgrade()
        assert conn.exec_driver_sql("SELECT count(*) FROM users").scalar_one() == 1
        assert conn.exec_driver_sql("SELECT package_code FROM ai_package_default").scalar_one() == "default"
        with pytest.raises(sa.exc.IntegrityError, match="activated_ai_version_is_immutable"):
            conn.exec_driver_sql("UPDATE ai_package_versions SET notes = 'mutation'")
        assert conn.exec_driver_sql("SELECT notes FROM ai_package_versions").scalar_one() == ""
    engine.dispose()
