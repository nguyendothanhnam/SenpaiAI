import csv
import importlib.util
import io
import json
import sys
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from types import SimpleNamespace

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi import FastAPI
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy.orm import sessionmaker

from app.api.auth import router
from app.core.auth import create_access_token
from app.core.database import Base, get_db
from app.data.avatar_catalog import PRESET_AVATARS
from app.models.database import User

PROFILE = "/auth/me"
AVATAR = f"{PROFILE}/avatar"
CATALOG = f"{AVATAR}/catalog"
STORED_FIELDS = ("avatar_type", "avatar_code", "avatar_color", "avatar_updated_at")


@pytest.fixture
def context(tmp_path):
    engine = sa.create_engine(f"sqlite:///{tmp_path / 'avatars.sqlite'}")

    @sa.event.listens_for(engine, "connect")
    def setup(connection, _record):
        connection.create_function("char_length", 1, len)
        connection.execute("PRAGMA foreign_keys=ON")

    Base.metadata.create_all(engine)
    sessions = sessionmaker(bind=engine)
    emails = ["first@example.com", "second@example.com"]
    with sessions.begin() as db:
        db.add_all([
            User(email=email, username=f"learner_{index}", hashed_password="unused")
            for index, email in enumerate(emails)
        ])

    def test_db():
        with sessions() as db:
            yield db

    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_db] = test_db
    headers = [{"Authorization": f"Bearer {create_access_token({'sub': email})}"} for email in emails]
    with TestClient(app) as client:
        yield client, headers, engine
    engine.dispose()


def test_catalog_assets_and_legacy_profile(context):
    client, (owner, _), _ = context
    assert client.get(CATALOG).status_code in (401, 403)
    assert client.put(AVATAR, json={"type": "initials"}).status_code in (401, 403)
    profile = client.get(PROFILE, headers=owner).json()
    assert profile["username"] == "learner_0"
    assert all(profile[field] is None for field in (*STORED_FIELDS, "avatar_asset_path"))

    response = client.get(CATALOG, headers=owner)
    assert response.status_code == 200
    presets = response.json()["presets"]
    assert len({item["code"] for item in presets}) == len(presets) == 12
    public = Path(__file__).resolve().parents[2] / "frontend/public"
    for item in presets:
        assert item["unlocked"] is True
        assert item["group"] in {"nature", "scenery", "objects"}
        assert set(item["names"]) == {"vi", "en", "ja"}
        asset = public / item["asset_path"].lstrip("/")
        assert asset.stat().st_size <= 12 * 1024
        with Image.open(asset) as image:
            assert (image.format, image.size, image.mode) == ("WEBP", (128, 128), "RGB")
            image.load()


@pytest.mark.parametrize("kind", ["badge", "shop"])
def test_locked_avatar_uses_server_entitlement(context, monkeypatch, kind):
    client, (owner, _), _ = context
    monkeypatch.setitem(PRESET_AVATARS, "sakura", {
        **PRESET_AVATARS["sakura"],
        "unlock": {"kind": kind, "key": "future-item"},
    })
    item = next(item for item in client.get(CATALOG, headers=owner).json()["presets"] if item["code"] == "sakura")
    assert item["unlocked"] is False
    assert item["unlock"] == {"kind": kind, "key": "future-item"}
    selection = {"type": "preset", "code": "sakura"}
    response = client.put(AVATAR, json=selection, headers=owner)
    assert (response.status_code, response.json()["detail"]) == (403, "avatar_locked")
    assert client.put(AVATAR, json={**selection, "unlocked": True}, headers=owner).status_code == 422
    assert client.get(PROFILE, headers=owner).json()["avatar_type"] is None


@pytest.mark.parametrize("selection", [
    {"type": "initials", "color": "#FFFFFF"},
    {"type": "initials", "color": "x" * 17},
    {"type": "initials", "code": "sakura"},
    {"type": "preset", "code": "unknown"},
    {"type": "preset", "code": "x" * 33},
    {"type": "preset", "code": "sakura", "color": "rose"},
    {"type": "preset", "code": "sakura", "asset_path": "/avatars/fuji.webp"},
    {"type": "upload"},
])
def test_rejects_invalid_selections(context, selection):
    client, (owner, _), _ = context
    assert client.put(AVATAR, json=selection, headers=owner).status_code == 422
    assert client.get(PROFILE, headers=owner).json()["avatar_type"] is None


def test_two_users_export_reset_and_account_deletion(context, monkeypatch):
    client, (owner, other), engine = context
    selection = {"type": "preset", "code": "sakura"}
    other_id = client.get(PROFILE, headers=other).json()["id"]
    assert client.put(AVATAR, json={**selection, "user_id": other_id}, headers=owner).status_code == 422
    assert client.put(AVATAR, json={"type": "initials", "color": "jade"}, headers=other).status_code == 200
    response = client.put(f"{AVATAR}?user_id={other_id}", json=selection, headers=owner)
    assert response.status_code == 200, response.text
    saved = response.json()
    assert saved["avatar_asset_path"] == "/avatars/sakura.webp"
    assert saved["avatar_updated_at"]
    updated = client.put(PROFILE, json={"learning_goals": ["N4"]}, headers=owner).json()
    assert {field: updated[field] for field in saved} == saved
    assert client.get(PROFILE, headers=other).json()["avatar_color"] == "jade"

    def check_fields(row):
        for field in ("avatar_type", "avatar_code", "avatar_color"):
            assert row[field] == saved[field]
        assert datetime.fromisoformat(row["avatar_updated_at"]) == datetime.fromisoformat(saved["avatar_updated_at"])

    response = client.get(f"{PROFILE}/export", headers=owner)
    assert response.status_code == 200, response.text
    check_fields(response.json()["user_profile"])
    response = client.get(f"{PROFILE}/export/download", headers=owner)
    assert response.status_code == 200, response.text
    rows = response.json()["tables"]["users"]
    assert len(rows) == 1
    check_fields(rows[0])
    response = client.get(f"{PROFILE}/export/download?format=zip", headers=owner)
    assert response.status_code == 200, response.text
    with zipfile.ZipFile(io.BytesIO(response.content)) as archive:
        check_fields(json.loads(archive.read("data.json"))["tables"]["users"][0])
        rows = list(csv.DictReader(io.StringIO(archive.read("users.csv").decode("utf-8-sig"))))
        assert len(rows) == 1 and rows[0]["avatar_code"] == "sakura"

    reset = client.delete(AVATAR, headers=owner).json()
    assert reset["avatar_type"] == "initials"
    assert reset["avatar_code"] is reset["avatar_asset_path"] is reset["avatar_color"] is None
    assert client.put(AVATAR, json={"type": "initials", "color": "theme"}, headers=owner).json() == reset

    monkeypatch.setitem(sys.modules, "app.services.vector_db", SimpleNamespace(
        chroma_service=SimpleNamespace(delete_user=lambda user_id: None),
    ))
    assert client.put(AVATAR, json=selection, headers=owner).status_code == 200
    assert client.delete(PROFILE, headers=owner).status_code == 204
    assert client.get(PROFILE, headers=owner).status_code == 401
    with engine.connect() as connection:
        assert connection.execute(sa.select(User.email, User.avatar_color)).all() == [("second@example.com", "jade")]


def test_simultaneous_duplicate_uses_one_update(context):
    client, (owner, _), engine = context
    with engine.begin() as connection:
        connection.exec_driver_sql("CREATE TABLE avatar_writes (user_id INTEGER)")
        connection.exec_driver_sql("""
            CREATE TRIGGER record_avatar_write AFTER UPDATE OF avatar_type ON users
            BEGIN INSERT INTO avatar_writes VALUES (new.id); END
        """)
    selection = {"type": "preset", "code": "fuji"}
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures = [pool.submit(client.put, AVATAR, json=selection, headers=owner) for _ in range(4)]
    responses = [future.result() for future in futures]
    assert all(response.status_code == 200 for response in responses)
    assert all(response.json() == responses[0].json() for response in responses)
    with engine.connect() as connection:
        assert connection.exec_driver_sql("SELECT count(*) FROM avatar_writes").scalar_one() == 1


def test_migration_replay_and_existing_values():
    path = Path(__file__).parents[1] / "alembic/versions/0038_user_avatars.py"
    spec = importlib.util.spec_from_file_location("user_avatar_migration", path)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    assert migration.down_revision == "0037"
    engine = sa.create_engine("sqlite://")
    with engine.begin() as connection:
        connection.exec_driver_sql("CREATE TABLE users (id INTEGER PRIMARY KEY, username TEXT, avatar_type VARCHAR(12))")
        connection.exec_driver_sql("INSERT INTO users VALUES (1, 'learn_1', NULL), (2, 'learn_2', 'initials')")
        migration.op = Operations(MigrationContext.configure(connection))
        migration.upgrade()
        connection.exec_driver_sql("UPDATE users SET avatar_color = 'jade' WHERE id = 2")
        migration.upgrade()
        rows = connection.exec_driver_sql("SELECT avatar_type, avatar_color FROM users ORDER BY id").all()
        assert rows == [(None, None), ("initials", "jade")]
        migration.downgrade()
        migration.downgrade()
        assert connection.exec_driver_sql("SELECT username FROM users ORDER BY id").scalars().all() == ["learn_1", "learn_2"]
    engine.dispose()
