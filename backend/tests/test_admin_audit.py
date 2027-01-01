import ast
import csv
import json
import importlib.util
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations

from app.core.config import settings
from app.models import database as m
from app.services.admin_access import audit
from app.services.admin_audit import clean, operation_code
from scripts.cleanup_admin_audit import cleanup
from test_admin_ai_console import console
from test_ai_packages import fixture

URL = "/api/admin/ai/audit"


def test_filters_export_and_immutability(console):
    client, factory, _, (admin, uid, other), (headers, normal, _) = console
    now = datetime.now(timezone.utc)
    with factory.begin() as db:
        actor = db.get(m.User, admin)
        email = actor.email
        username = actor.username
        for i in range(3):
            audit(db, actor_id=admin, target_id=uid, source="api", action="account_locked",
                  before={"status": "active"}, after={"reason": "=CHECK 100% " + str(i), "state": {"status": "locked"}})
        audit(db, source="api", target_id=other, action="account_unlocked", before=None,
              after={"reason": "password=Hidden123", "temporary_password": "Hidden123"})
        db.flush()
        assert "Hidden123" not in str(db.scalar(sa.select(m.AdminAction).where(
            m.AdminAction.action == "account_unlocked")).after)
    for method in ("put", "delete", "patch"):
        assert client.request(method, URL, headers=headers).status_code == 405
    assert client.get(URL, headers=normal).status_code == 403
    params = dict(actor=email.upper(), action="account_locked", kind="user", reason="100%",
                  start=str(now.date() - timedelta(days=1)), end=str(now.date() + timedelta(days=1)))
    page = client.get(URL, headers=headers, params={**params, "limit": 2}).json()
    assert page["has_more"] and len(page["items"]) == 2
    assert page["items"][0]["actor"]["username"] == username
    assert email not in str(page) and "***" in page["items"][0]["actor"]["email"]
    tail = client.get(URL, headers=headers, params={**params, "actor": username, "offset": 2}).json()
    assert len(tail["items"]) == 1 and tail["items"][0]["id"] not in {item["id"] for item in page["items"]}
    for change in ({"actor": "impossible"}, {"kind": "shop"}, {"reason": "other"}, {"end": "2001-01-01", "start": ""}):
        query = {key: val for key, val in {**params, **change}.items() if val}
        assert not client.get(URL, headers=headers, params=query).json()["items"]
    export = URL + "/export"
    body = {"confirm": True, "reason": "weekly review"}
    assert client.post(export, headers=normal, json=body).status_code == 403
    assert client.post(export, headers=headers, json={**body, "confirm": False}).status_code == 422
    assert client.post(export, headers=headers, json={**body, "reason": " "}).status_code == 422
    body["labels"] = {"Action": "Activity", "account_locked": "Lock sign-in"}
    result = client.post(export, headers=headers, json=body, params=params)
    assert result.status_code == 200
    rows = list(csv.reader(result.text.splitlines()))
    assert rows[0][1] == "Activity"
    assert all(line[1] == "Lock sign-in" for line in rows[1:])
    assert len(rows) == 4 and all(row[-1].startswith("'=") for row in rows[1:])
    assert email not in result.text and username not in result.text
    assert client.get(URL, headers=headers).json()["items"][0]["action"] == "audit_exported"
    with factory.begin() as db:
        db.get(m.User, uid).deleted_at = now
    deleted = client.get(URL, headers=headers, params=params).json()["items"][0]
    assert deleted["target"] == {"id": uid, "deleted": True}


def test_nested_redaction():
    data = {"reason": "email full@example.org", "password": "hidden", "session_id": "hidden",
            "configuration": {"api_key": "hidden", "notes": "Bearer hidden", "daily_tokens": 85},
            "benefits": ["api-key: hidden", {"cookie": "hidden"}]}
    archived = {"reason": "temporary password = hidden", "state": {"status": "active", "password": "hidden"}}
    assert clean(archived)["state"] == {"status": "active"}
    assert "hidden" not in str(clean(archived))
    assert archived["state"]["password"] == "hidden"
    assert "hidden" not in str(clean(data))
    assert "full@example.org" not in str(clean(data))
    assert clean(data)["configuration"]["daily_tokens"] == 85


def test_retention_and_migration(console, monkeypatch):
    _, factory, _, (admin, uid, _), _ = console
    path = Path(__file__).parents[1] / "alembic/versions/0054_admin_audit.py"
    spec = importlib.util.spec_from_file_location("audit_revision", path)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    with factory.begin() as db:
        with Operations.context(MigrationContext.configure(db.connection())):
            migration.upgrade()
            migration.upgrade()
        audit(db, actor_id=admin, target_id=uid, source="api", action="account_exported", before=None,
              after={"operation_id": "request-1234", "reason": "fixture"})
    with factory.begin() as db:
        with pytest.raises(sa.exc.DatabaseError), db.begin_nested():
            db.execute(sa.update(m.AdminAction).values(action="forbidden"))
        monkeypatch.setattr(settings, "admin_audit_retention_days", None)
        assert cleanup(db) == 0
        monkeypatch.setattr(settings, "admin_audit_retention_days", 365)
        assert cleanup(db) == 0
        future = datetime.now(timezone.utc) + timedelta(days=366)
        assert cleanup(db, now=future) >= 1
        with pytest.raises(ValueError):
            cleanup(db, now=future, apply=True)
        removed = cleanup(db, now=future, apply=True, reason="retention test")
    with factory() as db:
        result = db.scalars(sa.select(m.AdminAction)).one()
        assert result.action == "audit_cleanup" and result.after["removed"] == removed
        assert db.get(m.AdminOperationReceipt, (admin, operation_code("request-1234")))


def test_audit_catalog_covers_writers_and_snapshots():
    root = Path(__file__).parents[2]
    actions = set()
    for file in (root / "backend/app").rglob("*.py"):
        source = file.read_text(encoding="utf-8")
        if not any(name in source for name in ("audit(", "_record(", "self.log(", "record(", "save(")):
            continue
        for call in ast.walk(ast.parse(source)):
            if not isinstance(call, ast.Call):
                continue
            name = getattr(call.func, "attr", getattr(call.func, "id", None))
            args = call.args
            if name == "audit":
                args = [pair.value for pair in call.keywords if pair.arg == "action"]
            elif name == "log" and file.stem == "ai_packages":
                args = args[:1]
            elif name == "_record":
                args = args[2:3]
            elif (name == "save" and file.stem == "admin_accounts") or (
                    name == "record" and file.stem in {"auth", "accounts"}):
                actions.update("account_" + item.value for node in args[3:4] for item in ast.walk(node)
                               if isinstance(item, ast.Constant) and isinstance(item.value, str))
                continue
            else:
                continue
            actions.update(node.value for node in args if isinstance(node, ast.Constant) and isinstance(node.value, str))
    actions.add("audit_cleanup")
    for lang in ["en", "vi"]:
        path = root / f"frontend/src/i18n/locales/{lang}/admin-ai.json"
        labels = json.loads(path.read_text(encoding="utf8"))
        assert actions == labels["history"]["verbs"].keys()
        assert actions == labels["auditEvents"].keys()
    inventory = (root / "docs/admin-audit.md").read_text(encoding="utf8")
    assert all("`" + code + "`" in inventory for code in actions)


def test_existing_sqlite_foreign_keys_are_removed_before_erasure():
    path = Path(__file__).parents[1] / "alembic/versions/0054_admin_audit.py"
    spec = importlib.util.spec_from_file_location("audit_revision", path)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    engine = sa.create_engine("sqlite://")
    with engine.begin() as conn:
        conn.exec_driver_sql("PRAGMA foreign_keys=ON")
        conn.exec_driver_sql("CREATE TABLE users (id INTEGER PRIMARY KEY)")
        conn.exec_driver_sql("""CREATE TABLE admin_actions (
            id VARCHAR(36) PRIMARY KEY, actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
            target_id INTEGER REFERENCES users(id) ON DELETE SET NULL, created_at DATETIME, payload JSON)""")
        conn.exec_driver_sql("INSERT INTO users VALUES (7)")
        conn.exec_driver_sql("INSERT INTO admin_actions VALUES ('example', 7, 7, CURRENT_TIMESTAMP, NULL)")
        with Operations.context(MigrationContext.configure(conn)):
            migration.upgrade()
            migration.upgrade()
        conn.exec_driver_sql("DELETE FROM users WHERE id=7")
        assert conn.exec_driver_sql("SELECT actor_id, target_id FROM admin_actions").one() == (7, 7)
