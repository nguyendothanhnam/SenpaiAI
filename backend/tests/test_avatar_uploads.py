import base64
import importlib.util
import json
import sys
import zipfile
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from types import SimpleNamespace

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from PIL import Image
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.database import AvatarMedia, User
from app.services import avatar_media as media
from test_user_avatars import AVATAR, CATALOG, PROFILE, context


def encoded(format="PNG", color="navy", size=(360, 240), **kwargs):
    output = BytesIO()
    with Image.new("RGB", size, color) as image:
        image.save(output, format, **kwargs)
    return output.getvalue()


@pytest.fixture
def uploads(context, tmp_path, monkeypatch):
    root = tmp_path / "private-media"
    monkeypatch.setattr(settings, "avatar_uploads_enabled", True)
    monkeypatch.setattr(settings, "avatar_media_dir", root)
    return *context, root


@pytest.mark.parametrize("format", ["JPEG", "PNG", "WEBP"])
def test_allowed_image_is_private_and_reencoded(uploads, format):
    client, (owner, other), _, root = uploads
    exif = Image.Exif()
    exif[0x010E] = "private camera note"
    raw = encoded(format, exif=exif)
    response = client.post(f"{AVATAR}/upload", content=raw, headers={**owner, "Content-Type": "text/plain"})
    assert response.status_code == 200, response.text
    saved = response.json()
    path = saved["avatar_asset_path"]
    assert saved["avatar_type"] == "upload"
    assert client.get(PROFILE, headers=owner).json()["avatar_asset_path"] == path
    assert client.get(path, headers=other).status_code == 404
    assert client.get(path).status_code in (401, 403)
    served = client.get(path, headers=owner)
    assert served.status_code == 200 and served.headers["content-type"] == "image/webp"
    assert served.headers["cache-control"] == "private, no-cache"
    assert served.headers["vary"] == "Authorization"
    assert client.get(path, headers={**owner, "If-None-Match": served.headers["etag"]}).status_code == 304
    assert client.get(path, headers={**other, "If-None-Match": served.headers["etag"]}).status_code == 404
    native = client.get(path, params={"representation": "base64"}, headers=owner)
    assert native.status_code == 200 and base64.b64decode(native.json()["content"]) == served.content
    (file,) = root.iterdir()
    assert media.KEY.fullmatch(file.stem) and file.suffix == ".webp"
    assert file.read_bytes() == served.content and served.content != raw
    with Image.open(BytesIO(served.content)) as image:
        assert image.size == (256, 256) and image.format == "WEBP"
        assert not image.getexif()
        assert not {"icc_profile", "exif", "xmp"}.intersection(image.info)


@pytest.mark.parametrize("body", [
    b"not an image",
    b'<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"></svg>',
    b"",
    encoded()[:80],
])
def test_rejects_faked_jpeg_svg_and_corrupt_data(uploads, body):
    client, (owner, _), _, root = uploads
    headers = {**owner, "Content-Type": "image/jpeg", "Content-Disposition": 'attachment; filename="avatar.jpg"'}
    response = client.post(f"{AVATAR}/upload", content=body, headers=headers)
    assert (response.status_code, response.json()) == (422, {"detail": "avatar_image_format"})
    assert not root.exists()


def test_rejects_large_body_with_or_without_content_length(uploads, monkeypatch):
    client, (owner, _), _, root = uploads
    monkeypatch.setattr(media, "MAX_BYTES", 128)
    too_large = b"x" * 129
    for body in (too_large, iter((too_large[:64], too_large[64:]))):
        response = client.post(f"{AVATAR}/upload", content=body, headers=owner)
        assert (response.status_code, response.json()) == (413, {"detail": "avatar_image_too_large"})
    assert not root.exists()


def test_low_byte_high_pixel_image_is_rejected_before_full_decode(uploads):
    client, (owner, _), _, root = uploads
    with Image.new("1", (5000, 4000)) as image:
        output = BytesIO()
        image.save(output, "PNG")
    assert output.tell() < media.MAX_BYTES
    response = client.post(f"{AVATAR}/upload", content=output.getvalue(), headers=owner)
    assert (response.status_code, response.json()) == (422, {"detail": "avatar_image_dimensions"})
    assert not root.exists()


def test_animation_and_out_of_bounds_crop_are_rejected(uploads):
    client, (owner, _), _, root = uploads
    with Image.new("RGB", (24, 24), "red") as second:
        animated = encoded(size=(24, 24), save_all=True, append_images=[second], duration=100)
    assert client.post(f"{AVATAR}/upload", content=animated, headers=owner).json()["detail"] == "avatar_image_format"
    for query in ("x=-0.1", "y=2", "zoom=10", "zoom=NaN"):
        assert client.post(f"{AVATAR}/upload?{query}", content=encoded(), headers=owner).status_code == 422
    assert not root.exists()


def test_crop_uses_oriented_coordinates_and_removes_metadata(uploads):
    client, (owner, _), _, _ = uploads
    output = BytesIO()
    exif = Image.Exif()
    exif[0x0112] = 6
    with Image.new("RGB", (200, 100), "red") as image:
        image.paste("blue", (100, 0, 200, 100))
        image.save(output, "JPEG", exif=exif)
    saved = client.post(f"{AVATAR}/upload?x=0.5&y=1&zoom=1", content=output.getvalue(), headers=owner).json()
    with Image.open(BytesIO(client.get(saved["avatar_asset_path"], headers=owner).content)) as transformed:
        red, _, blue = transformed.getpixel((128, 128))
        assert blue > 200 and red < 40
        assert not transformed.getexif()


def test_rate_limit_counts_failed_attempts_and_is_per_owner(uploads):
    client, (owner, other), engine, _ = uploads
    for _ in range(media.ATTEMPTS):
        assert client.post(f"{AVATAR}/upload", content=b"bad photo", headers=owner).status_code == 422
    limited = client.post(f"{AVATAR}/upload", content=encoded(), headers=owner)
    assert (limited.status_code, limited.json()) == (429, {"detail": "avatar_upload_limit"})
    assert 0 < int(limited.headers["retry-after"]) <= media.WINDOW_SECONDS
    assert client.post(f"{AVATAR}/upload", content=encoded(), headers=other).status_code == 200
    with Session(engine) as db, db.begin():
        db.execute(sa.update(User).where(User.username == "learner_0").values(
            avatar_upload_window_at=int(datetime.now(timezone.utc).timestamp()) - media.WINDOW_SECONDS,
        ))
    assert client.post(f"{AVATAR}/upload", content=encoded(), headers=owner).status_code == 200


def test_repeated_parallel_photo_keeps_one_file_and_timestamp(uploads):
    client, (owner, _), engine, root = uploads
    payload = encoded()
    with ThreadPoolExecutor(max_workers=3) as pool:
        futures = [pool.submit(client.post, f"{AVATAR}/upload", content=payload, headers=owner) for _ in range(3)]
    responses = [future.result() for future in futures]
    assert all(response.status_code == 200 for response in responses)
    assert all(response.json() == responses[0].json() for response in responses)
    assert len(list(root.iterdir())) == 1
    with Session(engine) as db:
        assert db.scalar(sa.select(sa.func.count()).select_from(AvatarMedia)) == 1


def test_replacement_export_preset_reset_and_account_deletion(uploads, monkeypatch):
    client, (owner, other), engine, root = uploads
    first = client.post(f"{AVATAR}/upload", content=encoded(color="red"), headers=owner).json()["avatar_asset_path"]
    second = client.post(f"{AVATAR}/upload", content=encoded(color="green"), headers=owner).json()["avatar_asset_path"]
    other_image = client.post(f"{AVATAR}/upload", content=encoded(color="blue"), headers=other).json()["avatar_asset_path"]
    assert first != second and client.get(first, headers=owner).status_code == 404
    assert not (root / f"{first.rsplit('/', 1)[1]}.webp").exists()
    current_bytes = client.get(second, headers=owner).content
    for url in (f"{PROFILE}/export", f"{PROFILE}/export/download"):
        payload = client.get(url, headers=owner).json()
        assert base64.b64decode(payload["avatar_image"]["content"]) == current_bytes
        profile = payload["user_profile"] if "user_profile" in payload else payload["tables"]["users"][0]
        assert profile["avatar_upload_attempts"] == 2
        assert profile["avatar_upload_window_at"] > 0
    archive = client.get(f"{PROFILE}/export/download?format=zip", headers=owner)
    with zipfile.ZipFile(BytesIO(archive.content)) as bundle:
        assert bundle.read("avatar.webp") == current_bytes
        assert base64.b64decode(json.loads(bundle.read("data.json"))["avatar_image"]["content"]) == current_bytes
    assert client.put(AVATAR, json={"type": "preset", "code": "fuji"}, headers=owner).status_code == 200
    assert len(list(root.iterdir())) == 1
    assert client.post(f"{AVATAR}/upload", content=encoded(), headers=owner).status_code == 200
    assert client.delete(AVATAR, headers=owner).status_code == 200
    assert len(list(root.iterdir())) == 1
    assert client.post(f"{AVATAR}/upload", content=encoded(), headers=owner).status_code == 200
    monkeypatch.setitem(sys.modules, "app.services.vector_db", SimpleNamespace(
        chroma_service=SimpleNamespace(delete_user=lambda user_id: None),
    ))
    assert client.delete(PROFILE, headers=owner).status_code == 204
    assert len(list(root.iterdir())) == 1
    assert client.get(other_image, headers=other).status_code == 200
    with Session(engine) as db:
        assert db.scalar(sa.select(sa.func.count()).select_from(AvatarMedia)) == 1


def test_disabled_upload_still_serves_and_cleans_existing_picture(uploads, monkeypatch):
    client, (owner, _), _, root = uploads
    path = client.post(f"{AVATAR}/upload", content=encoded(), headers=owner).json()["avatar_asset_path"]
    monkeypatch.setattr(settings, "avatar_uploads_enabled", False)
    assert client.get(CATALOG, headers=owner).json()["upload"]["enabled"] is False
    assert client.post(f"{AVATAR}/upload", content=encoded(), headers=owner).status_code == 403
    assert client.get(path, headers=owner).status_code == 200
    assert client.delete(AVATAR, headers=owner).status_code == 200
    assert list(root.iterdir()) == []


def test_file_deletion_is_retried_after_storage_error(uploads, monkeypatch):
    client, (owner, _), engine, root = uploads
    asset = client.post(f"{AVATAR}/upload", content=encoded(), headers=owner).json()["avatar_asset_path"]
    key = asset.rsplit("/", 1)[1]
    file = root / f"{key}.webp"
    original_unlink = Path.unlink

    def unavailable(path, *args, **kwargs):
        if path == file:
            raise PermissionError("temporary test error")
        return original_unlink(path, *args, **kwargs)

    with monkeypatch.context() as patch:
        patch.setattr(Path, "unlink", unavailable)
        assert client.delete(AVATAR, headers=owner).status_code == 200
        assert client.get(asset, headers=owner).status_code == 404
        assert file.exists()
    with Session(engine) as db:
        assert db.get(AvatarMedia, key).delete_after is not None
        media.remove_due(db, key)
        assert db.get(AvatarMedia, key) is None
    assert not file.exists()


def test_0039_upgrade_is_repeatable():
    path = Path(__file__).parents[1] / "alembic/versions/0039_avatar_uploads.py"
    spec = importlib.util.spec_from_file_location("avatar_upload_migration", path)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    assert migration.down_revision == "0038"
    engine = sa.create_engine("sqlite://")
    with engine.begin() as connection:
        connection.exec_driver_sql("CREATE TABLE users (id INTEGER PRIMARY KEY, avatar_type TEXT, avatar_upload_key VARCHAR(32))")
        connection.exec_driver_sql("INSERT INTO users VALUES (1, 'preset', NULL)")
        migration.op = Operations(MigrationContext.configure(connection))
        migration.upgrade()
        connection.exec_driver_sql("UPDATE users SET avatar_upload_attempts = 3 WHERE id = 1")
        migration.upgrade()
        assert connection.exec_driver_sql("SELECT avatar_type, avatar_upload_attempts FROM users").one() == ("preset", 3)
        assert sa.inspect(connection).has_table("avatar_media")
    engine.dispose()
