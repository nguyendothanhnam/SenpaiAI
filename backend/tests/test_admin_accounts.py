from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
import secrets
from unittest.mock import patch

import pytest
from sqlalchemy import select
from app.api import admin_accounts
from app.core.auth import AI_ADMIN_EMAIL, get_password_hash, verify_password
from app.models import database as m
from app.services import accounts
from app.services.auth_sessions import start_session
from test_admin_ai_console import console  # noqa: F401
from test_ai_packages import fixture  # noqa: F401

ROOT = "/api/admin/ai/users"
AUTH = "/api/auth"
PASSWORD = "learner-password"


@pytest.fixture
def env(console):
    client, factory, clock, ids, headers = console
    client.app.include_router(admin_accounts.router)
    with factory.begin() as db:
        user = db.get(m.User, ids[1])
        user.hashed_password = get_password_hash(PASSWORD)
        credentials = {"email": user.email, "password": PASSWORD}
    return client, factory, ids, headers, credentials


def op(**fields):
    return {"reason": "operator test", "confirm": True, "request_key": secrets.token_hex(16), **fields}


def test_lock_revokes_every_device_and_opens_when_due(env, monkeypatch):
    client, factory, (actor, uid, other), (admin, normal, _), login = env
    now = [accounts.now()]
    monkeypatch.setattr(accounts, "now", lambda: now[0])
    payload = op(ids=[uid, other], until=(now[0]+timedelta(hours=2)).isoformat())
    sessions = [client.post(AUTH+"/login", json=login).json() for _ in range(2)]
    assert client.post(ROOT+"/lock", headers=normal, json=payload).status_code == 403
    assert client.post(ROOT+"/lock", headers=admin, json=op(ids=[uid, actor])).status_code == 409
    assert client.get(AUTH+"/me", headers=normal).is_success
    assert client.post(ROOT+"/lock", headers=admin, json=op(ids=[uid], reason=" ")).status_code == 422
    assert client.post(ROOT+"/lock", headers=admin, json=payload).json() == {"count":2}
    assert client.get(AUTH+"/me", headers=normal).status_code == 401
    for session in sessions:
        bearer = {"Authorization":"Bearer "+session["access_token"]}
        assert client.get(AUTH+"/me", headers=bearer).status_code == 401
        assert client.post(AUTH+"/refresh", json={"refresh_token":session["refresh_token"]}).status_code == 401
    blocked = client.post(AUTH+"/login", json=login)
    assert blocked.json()["detail"]["code"] == "account_locked" and payload["reason"] not in blocked.text
    rows = client.get(ROOT, headers=admin, params={"status":"locked"}).json()["items"]
    assert {r["id"] for r in rows} == {uid,other}
    assert client.post(f"{ROOT}/{other}/unlock", headers=admin, json=op()).is_success
    now[0] += timedelta(hours=3)
    assert client.post(AUTH+"/login", json=login).is_success
    assert client.get(AUTH+"/me", headers=normal).status_code == 401
    with factory() as db:
        assert db.get(m.User, uid).last_login_at
        assert db.get(m.User, uid).is_active
    actions = client.get("/api/admin/ai/audit", headers=admin, params={"target_id":uid}).json()["items"]
    assert {r["action"] for r in actions} >= {"account_auto_unlock", "account_locked"}
    assert all(row["target_id"] == uid for row in actions)


def test_create_reset_first_login_and_no_secret_retention(env):
    client, factory, (_, uid, _), (admin, normal, _), _ = env
    body = op(username="test_new", email="fresh@example.com", role="user", package_code="default")
    assert client.post(ROOT, headers=normal, json=body).status_code == 403
    assert client.post(ROOT, headers=admin, json={**body, "password":"supplied"}).status_code == 422
    assert client.post(ROOT, headers=admin, json={**body,"role":"admin"}).status_code == 403
    result = client.post(ROOT, headers=admin, json=body)
    assert result.status_code == 201, result.text[:80] if result.status_code != 201 else ""
    assert "no-store" in result.headers["cache-control"]
    initial = result.json()
    secret = initial["temporary_password"]
    new_id = initial["id"]
    assert client.post(ROOT, headers=admin, json=body).status_code == 409
    for changes in ({"username":"not_taken"}, {"email":"newaddress@example.com"}):
        assert client.post(ROOT, headers=admin, json={**body,**op(),**changes}).status_code == 409
    with factory() as db:
        row = db.get(m.User, new_id)
        assert verify_password(secret,row.hashed_password) and secret != row.hashed_password
        assert db.scalar(select(m.AiPackageAssignment).where(m.AiPackageAssignment.user_id == new_id))
    form = {"email":body["email"], "password":secret}
    response = client.post(AUTH+"/login",json=form)
    assert response.json()["detail"] == "password_change_required" and "access_token" not in response.text
    new = {**form, "new_password":PASSWORD}
    assert client.post(AUTH+"/initial-password",json={**new,"new_password":"bad"}).status_code == 422
    assert client.post(AUTH+"/initial-password",json=new).is_success
    assert client.post(AUTH+"/initial-password",json=new).status_code == 401
    token = client.post(AUTH+"/login",json={**form,"password":PASSWORD}).json()["access_token"]
    path = f"{ROOT}/{new_id}/reset-password"
    change = op()
    with ThreadPoolExecutor(max_workers=2) as pool:
        results = list(pool.map(lambda _: client.post(path,headers=admin,json=change), range(2)))
    assert sorted(r.status_code for r in results) == [200,409]
    assert client.get(AUTH+"/me",headers={"Authorization":"Bearer "+token}).status_code == 401
    assert client.get(AUTH+"/me",headers=normal).is_success
    for url in [ROOT, f"{ROOT}/{new_id}/usage", "/api/admin/ai/audit"]:
        data = client.get(url, headers=admin)
        assert data.is_success and secret not in data.text and form["email"] not in data.text
    assert client.post(f"{ROOT}/{uid}/logout-all", headers=admin, json=op()).is_success
    assert client.get(AUTH+"/me",headers=normal).status_code == 401


def test_purge_visible_account_tag_checks_state_target_and_audit(env):
    client, factory, (actor, uid, other), (admin, learner, _), login = env
    with factory() as db:
        name = db.get(m.User, uid).username
    tag = f"{name}#{uid}"
    url = f"{ROOT}/{uid}/purge"

    def purge(headers=admin, **body):
        return client.post(url, headers=headers, json=op(**body))

    assert purge(learner, account_tag=tag).status_code == 403
    assert purge(account_tag=tag).status_code == 409
    assert client.post(ROOT + "/lock", headers=admin, json=op(ids=[uid])).is_success
    assert purge().status_code == 422
    assert purge(account_tag=tag, email=login["email"]).status_code == 422
    assert purge(account_tag=tag, reason=" ").status_code == 422
    assert purge(account_tag=tag, confirm=False).status_code == 422
    for wrong in (name, f"#{uid}", f"{name}#{other}", f"other#{uid}"):
        response = purge(account_tag=wrong)
        assert response.status_code == 409
        assert response.json()["detail"] == "account_tag_mismatch"
    assert purge(account_tag=tag).status_code == 204
    with factory() as db:
        assert db.get(m.User, uid) is None
        event = db.scalar(select(m.AdminAction).where(m.AdminAction.action == "account_purge"))
        assert event.actor_ref == actor and event.target_ref == uid
        assert event.after["reason"] == "operator test"
        assert tag not in str(event.after) and login["email"] not in str(event.after)


def test_purge_anonymized_account_requires_its_visible_number(env):
    client, _, (_, uid, other), (admin, *_), _ = env
    path = f"{ROOT}/{uid}"
    assert client.post(path + "/soft-delete", headers=admin, json=op()).status_code == 204
    assert client.post(path + "/purge", headers=admin, json=op(account_tag=f"#{other}")).status_code == 409
    assert client.post(path + "/purge", headers=admin, json=op(account_tag=f"#{uid}")).status_code == 204


def test_erase_export_anonymize_and_guard(env, tmp_path, monkeypatch):
    client, factory, (actor, uid, _), (admin, normal, _), login = env
    path = f"{ROOT}/{uid}"
    for command in ("soft-delete","purge","reset-password","logout-all","export"):
        body = op(email=AI_ADMIN_EMAIL) if command == "purge" else op()
        assert client.post(f"{ROOT}/{actor}/"+command,headers=admin,json=body).status_code == 409
        assert client.post(path+"/"+command,headers=normal,json=body).status_code == 403
    assert client.post(path+"/purge",headers=admin,json=op(email=login["email"])).status_code == 409
    response = client.post(path+"/export",headers=admin,json=op())
    assert response.status_code == 200 and response.content.startswith(b"PK")
    with factory.begin() as db:
        db.add(m.FlashcardDeck(user_id=uid, title="private deck"))
        db.add(m.UserGameProfile(user_id=uid, points_balance=100))
        now = accounts.now()
        db.add(m.AiOrder(code="a"*32,user_id=uid,package_code="default",version=1,amount=50000,
                         provider="mock",sandbox=True,state="paid",created_at=now,paid_at=now,
                         expires_at=now+timedelta(hours=1)))
    from app.services import vector_db as vectors
    index = vectors.chroma_service
    monkeypatch.setattr(index, "vector_file", str(tmp_path / "private-index.json"))
    monkeypatch.setattr(index, "records", {
        "owned": {"document_id":"174", "metadata":{"user_id":uid}},
        "cv": {"document_id":f"user_{uid}_cv_3", "metadata":{}},
        "shared": {"document_id":"333", "metadata":{"scope":"system"}},
    })
    with factory.begin() as db:
        db.add(m.Document(document_type="culture",jlpt_level="N5",id=174, title="private", content="private", user_id=uid, scope="personal"))
        db.add(m.Document(document_type="culture",jlpt_level="N5",id=333, title="shared", content="general", scope="system"))
    with patch.object(index, "delete_user", wraps=index.delete_user) as clean:
        assert client.post(path+"/soft-delete",headers=admin,json=op()).status_code == 204
        clean.assert_called_with(uid)
        assert set(index.records) == {"shared"}
        assert "owned" not in (tmp_path / "private-index.json").read_text(encoding="utf8")
        with factory() as db:
            assert not db.get(m.Document,174) and db.get(m.Document,333)
            assert not db.scalar(select(m.FlashcardDeck.id).where(m.FlashcardDeck.user_id == uid))
            assert not db.get(m.UserGameProfile, uid)
        with factory() as db:
            row = db.get(m.User,uid)
            assert row.deleted_at and row.email != login["email"] and not row.is_active
            assert db.get(m.AiOrder,"a"*32).user_id is None
        assert client.post(path+"/unlock",headers=admin,json=op()).status_code == 404
        assert client.post(path+"/purge",headers=admin,json=op(email="wrong@example.com")).status_code == 409
        assert client.post(path+"/purge",headers=admin,json=op(email=login["email"])).status_code == 204
    with factory() as db:
        assert not db.get(m.User,uid) and db.get(m.AiOrder,"a"*32).state == "paid"
        assert db.scalar(select(m.AdminAction.id).where(m.AdminAction.action=="account_purge"))


def test_visible_reason_expired_temporary_and_replay(env):
    client, factory, (_, uid, _), (admin, _, _), credentials = env
    batch = op(ids=[uid], public=True)
    assert client.post(ROOT+"/lock", headers=admin, json=batch).is_success
    response = client.post(AUTH+"/login", json=credentials)
    assert response.status_code == 403 and response.json()["detail"]["reason"] == batch["reason"]
    assert client.post(f"{ROOT}/{uid}/unlock", headers=admin, json=op()).is_success
    # An old retry arriving after the unlock must not relock the user.
    assert client.post(ROOT+"/lock", headers=admin, json=batch).status_code == 409
    change = client.post(f"{ROOT}/{uid}/reset-password", headers=admin, json=op())
    assert change.is_success
    form = {**credentials, "password":change.json()["temporary_password"]}
    with factory.begin() as db:
        db.get(m.User, uid).temporary_until = accounts.now() - timedelta(seconds=1)
    assert client.post(AUTH+"/login", json=form).json()["detail"] == "temporary_expired"
    assert client.post(AUTH+"/initial-password", json={**form, "new_password":PASSWORD}).status_code == 403


def test_migration_is_additive_and_repeatable():
    from importlib.util import module_from_spec, spec_from_file_location
    from pathlib import Path
    import sqlalchemy as sa
    from alembic.migration import MigrationContext
    from alembic.operations import Operations

    path = Path(__file__).parents[1] / "alembic/versions/0052_account_lifecycle.py"
    spec = spec_from_file_location("account_revision", path)
    migration = module_from_spec(spec)
    spec.loader.exec_module(migration)
    engine = sa.create_engine("sqlite://")
    with engine.begin() as conn, Operations.context(MigrationContext.configure(conn)):
        conn.exec_driver_sql("CREATE TABLE users (id INTEGER PRIMARY KEY, is_active BOOLEAN)")
        conn.exec_driver_sql("INSERT INTO users VALUES (1, 1), (2, 0)")
        migration.upgrade()
        migration.upgrade()
        assert conn.exec_driver_sql("SELECT id, is_active, deleted_at, last_login_at FROM users ORDER BY id").all() == [
            (1,1,None,None), (2,0,None,None)]
    engine.dispose()
