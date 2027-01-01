from base64 import b64encode
from io import BytesIO
from uuid import uuid4
from pathlib import Path
from importlib.util import module_from_spec, spec_from_file_location

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from PIL import Image
from sqlalchemy import select

from app.core.config import settings
from app.models import database as m
from app.services import shop_media, pet_shop, pet_service, shop_catalog
from test_gold_shop import store, ADMIN, SHOP, edit
from test_ai_packages import fixture
from test_pet_shop import shop, _level


def image(fmt="PNG", size=(600, 340)):
    out = BytesIO()
    with Image.new("RGB", size, "navy") as picture:
        metadata = Image.Exif()
        metadata[270] = "private-metadata"
        picture.save(out, fmt, exif=metadata)
    return out.getvalue()


def payload(code="paper-cloud", status="selling", raw=None, **fields):
    raw = raw or image()
    return dict(item_id=code, item_type="background", price=125, display_order=2, status=status,
                translations={lang: {"name": "Cloud " + lang, "description": "A soft cloud " + lang}
                              for lang in ("vi", "en")},
                reason="new listing", confirm=True, request_key=uuid4().hex,
                image=b64encode(raw).decode(), digest=shop_media.preview(raw)["digest"], **fields)


def transition(client, admin, code, op, version, owners=0, **fields):
    return client.post(ADMIN + "/background/" + code + "/transition", headers=admin, json={
        "operation": op, "confirm": True, "request_key": uuid4().hex, "version": version,
        "reason": "season change", "owners": owners, **fields})


def test_create_buy_archive_equip_and_history(store, tmp_path, monkeypatch):
    client, factory, (_, uid, _), (admin, first, other) = store
    monkeypatch.setattr(settings, "shop_media_dir", tmp_path / "media")
    body = payload(status="draft")
    code = body["item_id"]
    sku = ADMIN + "/background/" + code
    post = ADMIN + "/items"
    assert client.post(post, headers=first, json=body).status_code == 403
    assert client.post(post, json=body).status_code in (401, 403)
    for invalid in ({"item_id": "Bad_id"}, {"item_id": "a" * 41}, {"item_type": "theme"},
                    {"translations": {"en": {"name": "", "description": "no"}}},
                    {"price": -1}, {"confirm": False}, {"reason": " "}, {"item_id": "classic"}):
        assert client.post(post, headers=admin, json={**body, **invalid}).status_code in (409, 422)
    created = client.post(post, headers=admin, json=body)
    assert created.status_code == 201, created.text[:300]
    assert client.post(post, headers=admin, json=payload()).status_code == 409
    key = created.json()["image_key"]
    url = SHOP + "/images/" + key + ".webp"
    assert client.get(url).status_code == 404
    find = lambda headers: next((v for v in client.get(SHOP, headers=headers).json()["backgrounds"] if v["id"] == code), None)
    assert not find(first)
    assert client.post(sku + "/transition", headers=first, json={}).status_code == 403
    assert transition(client, admin, code, "publish", 1).is_success
    assert find(first)["translations"]["en"]["name"] == "Cloud en"
    assert "immutable" in client.get(url).headers["cache-control"]
    assert client.put(sku, headers=admin, json=edit(item_id="other", version=2)).status_code == 422
    assert client.put(sku, headers=admin, json=edit(price=135, version=2)).is_success
    purchase = dict(item_type="background", item_id=code, expected_price=135, equip=True)
    assert client.post(SHOP + "/purchase", headers=first, json=purchase).is_success
    assert transition(client, admin, code, "archive", 3).status_code == 409
    assert transition(client, admin, code, "archive", 3, owners=1).is_success
    assert find(first)["equipped"] and not find(first)["for_sale"] and not find(other)
    assert client.post(SHOP + "/purchase", headers=other, json=purchase).status_code == 409
    for value in (None, code):
        assert client.put("/api/rewards/equip", headers=first, json={"background_id": value}).is_success
    assert client.get("/api/rewards/me", headers=first).json()["active_image_key"] == key
    assert transition(client, admin, code, "delete", 4, owners=1, typed_code=code).status_code == 409
    assert transition(client, admin, code, "restore", 4, owners=1).is_success
    assert find(other)["price"] == 135
    assert len(client.get(sku + "/history", headers=admin).json()["items"]) == 5
    with factory() as db:
        assert db.get(m.UserGameProfile, uid).points_balance == 2865
        assert db.scalar(select(m.PointTransaction).where(m.PointTransaction.ref_id == code)).amount == -135
        logs = db.scalars(select(m.AdminAction).where(m.AdminAction.action == "gold_shop_changed")).all()
        assert {"create", "publish", "edit", "archive", "restore"} <= {e.after["operation"] for e in logs}
        assert all(e.after["reason"] and "image_key" not in str(e.after) for e in logs)


def test_delete_protection_and_file_cleanup(store, tmp_path, monkeypatch):
    client, factory, (uid, learner, _), (admin, _, _) = store
    monkeypatch.setattr(settings, "shop_media_dir", tmp_path)
    for code in ["unused", "with-history"]:
        result = client.post(ADMIN + "/items", headers=admin, json=payload(code))
        assert result.status_code == 201, result.text[:300]
        path = shop_media.path(result.json()["image_key"])
        assert path.is_file()
        assert transition(client, admin, code, "delete", 1, typed_code="wrong").status_code == 422
        if code == "with-history":
            with factory.begin() as db:
                db.add(m.PointTransaction(user_id=learner, amount=-5, reason="fixture", ref_type="purchase", ref_id=code,
                                          idempotency_key="historic-purchase", balance_after=90))
        response = transition(client, admin, code, "delete", 1, typed_code=code)
        if code == "unused":
            assert response.is_success and not path.exists()
            with factory() as db:
                assert db.get(m.GoldShopItem, ("background", code)) is None
                assert db.get(m.GoldShopContent, code) is None
                assert db.get(m.GoldShopCode, ("background", code))
            assert len(client.get(ADMIN + "/background/unused/history", headers=admin).json()["items"]) == 2
            assert client.post(ADMIN + "/items", headers=admin, json=payload(code)).status_code == 409
        else:
            assert response.status_code == 409 and path.exists()
    for code in ["classic", "sakura"]:
        body = dict(confirm=True, version=1, request_key=uuid4().hex, reason="testing", owners=0,
                    operation="delete", typed_code=code)
        assert client.post(ADMIN + "/theme/" + code + "/transition", headers=admin, json=body).status_code == 409


def test_upload_authority_formats_limits_and_metadata(store):
    client, _, _, (admin, normal, _) = store
    url = ADMIN + "/preview"
    assert client.post(url, headers=normal, content=image()).status_code == 403
    for fmt in ("JPEG", "WEBP", "PNG"):
        raw = image(fmt)
        result = client.post(url, headers=admin, content=raw)
        assert result.is_success
        clean = shop_media.sanitize(raw)
        assert Image.open(BytesIO(clean)).format == "WEBP" and b"private-metadata" not in clean
    for data in (b"<svg/>", b"renamed.png", b"%PDF", image("GIF"), image(size=(4010, 4000))):
        assert client.post(url, headers={**admin, "Content-Type": "image/png"}, content=data).status_code == 422
    assert client.post(url, headers=admin, content=b"x" * (shop_media.MAX_BYTES + 1)).status_code == 413


def test_pet_templates_and_archived_equipment(shop, tmp_path, monkeypatch):
    from types import SimpleNamespace
    factory, clock = shop
    with factory.begin() as db:
        for table in (m.GoldShopCode, m.GoldShopItem, m.GoldShopContent, m.GoldShopChange,
                      m.AdminAction, m.UserUnlockedItem):
            table.__table__.create(db.connection(), checkfirst=True)
    monkeypatch.setattr(settings, "shop_media_dir", tmp_path)
    code = "sun-hat"
    template = next(k for k, v in shop_catalog.policy.PET_CATALOG.items() if v.slot == "hat")
    params = payload(code)
    params.update(item_type="outfit", template=template)
    with factory.begin() as db:
        editor = SimpleNamespace(actor=1, db=db)
        shop_catalog.create(editor, shop_catalog.NewItem(**params), shop_media.sanitize(image()))
    with factory.begin() as db:
        _level(db, level=9)
        view = pet_shop.snapshot(db, 1)
        assert any(item["id"] == code for item in view["items"])
        pet_shop.purchase(db, 1, code, pet_service.app_day(clock[0]), 125, uuid4())
    with factory.begin() as db:
        shop_catalog.transition(SimpleNamespace(db=db, actor=1), "outfit", code, shop_catalog.Transition(
            operation="archive", owners=1, confirm=True, version=1, request_key=uuid4().hex, reason="end sale"))
    with factory.begin() as db:
        assert pet_shop.equip(db, 1, "hat", code)["equipped"]["hat"] == code
        assert not next(v for v in pet_shop.snapshot(db, 1)["items"] if v["id"] == code)["can_purchase"]
        assert not any(v["id"] == code for v in pet_shop.snapshot(db, 2)["items"])


def test_upload_rate_and_preview_binding(store, monkeypatch, tmp_path):
    client, factory, _, (admin, normal, _) = store
    monkeypatch.setattr(settings, "shop_media_dir", tmp_path)
    params = payload("test-rate")
    params["digest"] = "0" * 64
    assert client.post(ADMIN + "/items", headers=admin, json=params).status_code == 422
    assert not list(tmp_path.glob("*.webp"))
    with factory.begin() as db:
        quota = db.scalars(select(m.ShopUploadQuota)).one()
        quota.attempts = 30
    response = client.post(ADMIN + "/preview", headers=admin, content=image())
    assert response.status_code == 429 and int(response.headers["retry-after"]) > 0


def test_nested_names_edited_history_and_code_reservation(store, tmp_path, monkeypatch):
    client, factory, _, (admin, learner, _) = store
    monkeypatch.setattr(settings, "shop_media_dir", tmp_path)
    body = payload("new-stone")
    sku = ADMIN + "/background/new-stone"
    assert client.post(ADMIN + "/items", headers=admin, json=body).is_success
    assert client.post(ADMIN + "/items", headers=admin, json=body).is_success
    assert client.post(ADMIN + "/items", headers=admin, json={**body, "price": 200}).status_code == 409
    assert client.post(ADMIN + "/items", headers=admin, json=payload("new-stone", template="bad")).status_code == 409
    body["translations"]["en"]["name"] = "Different title"
    changes = edit(translations=body["translations"])
    assert client.put(sku, headers=admin, json=changes).is_success
    assert client.put(sku, headers=admin, json=changes).is_success
    result = client.get(SHOP, headers=learner).json()["backgrounds"]
    assert next(item for item in result if item["id"] == "new-stone")["translations"]["en"]["name"] == "Different title"
    assert client.post(sku + "/transition", headers=learner, json={
        "confirm": True, "request_key": uuid4().hex, "reason": "test", "version": 2,
        "owners": 0, "operation": "delete", "typed_code": "new-stone"}).status_code == 403
    assert client.get(sku + "/history", headers=learner).status_code == 403
    assert transition(client, admin, "new-stone", "archive", 1).status_code == 409


def test_migration_converts_legacy_history_and_is_repeatable():
    path = Path(__file__).parents[1] / "alembic/versions/0055_shop_catalog.py"
    spec = spec_from_file_location("shop_revision", path)
    module = module_from_spec(spec)
    spec.loader.exec_module(module)
    with sa.create_engine("sqlite://").begin() as conn, Operations.context(MigrationContext.configure(conn)):
        conn.exec_driver_sql("PRAGMA foreign_keys=ON")
        conn.exec_driver_sql("CREATE TABLE users (id INTEGER PRIMARY KEY)")
        m.GoldShopItem.__table__.create(conn)
        conn.exec_driver_sql('''CREATE TABLE gold_shop_changes (
            item_type VARCHAR(32), item_id VARCHAR(64), version INTEGER,
            FOREIGN KEY (item_type, item_id) REFERENCES gold_shop_items (item_type, item_id),
            UNIQUE (item_type, item_id, version))''')
        conn.execute(m.GoldShopItem.__table__.insert().values(item_id="legacy", item_type="background",
                     name_key="old", description_key="old", price=210, display_order=11))
        conn.exec_driver_sql("INSERT INTO gold_shop_changes VALUES ('background','legacy',1)")
        module.upgrade()
        module.upgrade()
        conn.execute(m.GoldShopItem.__table__.delete().where(m.GoldShopItem.item_id == "legacy"))
        assert conn.exec_driver_sql("SELECT item_id FROM gold_shop_changes").scalar() == "legacy"
        assert not conn.exec_driver_sql("PRAGMA foreign_key_check").all()
        conn.exec_driver_sql("INSERT INTO gold_shop_changes VALUES ('background','legacy',2)")
        with pytest.raises(sa.exc.IntegrityError):
            conn.exec_driver_sql("INSERT INTO gold_shop_changes VALUES ('background','missing',1)")

def test_owner_count_staleness_legacy_equipment_and_zero_price_receipt(store, tmp_path, monkeypatch):
    client, factory, (_, uid, _), (admin, normal, _) = store
    monkeypatch.setattr(settings, "shop_media_dir", tmp_path)
    monkeypatch.setattr(settings, "gold_shop_min_price", 0)
    data = payload("free-sun")
    data.update(price=0)
    assert client.post(ADMIN + "/items", headers=admin, json=data).is_success
    assert client.post(SHOP + "/purchase", headers=normal, json={
        "item_type": "background", "item_id": "free-sun", "expected_price": 0}).is_success
    with factory.begin() as db:
        assert db.get(m.GoldShopCode, ("background", "free-sun")).purchased
        assert db.get(m.UserGameProfile, uid).active_background_id == "free-sun"
        assert db.get(m.UserGameProfile, uid).points_balance == 3000
    assert transition(client, admin, "free-sun", "delete", 1, owners=1, typed_code="free-sun").status_code == 409
    with factory.begin() as db:
        # Account erasure removes live unlocks and wallet references from this disposable database.
        db.get(m.UserGameProfile, uid).active_background_id = None
        db.execute(sa.delete(m.UserUnlockedItem).where(m.UserUnlockedItem.item_id == "free-sun"))
    assert transition(client, admin, "free-sun", "delete", 1, typed_code="free-sun").status_code == 409


def test_effect_presets_cannot_be_forged(store, tmp_path, monkeypatch):
    client, _, _, (admin, *_rest) = store
    monkeypatch.setattr(settings, "shop_media_dir", tmp_path)
    data = payload("custom-feed")
    template = next(k for k, entry in shop_catalog.policy.PET_CATALOG.items() if entry.kind == "food")
    data.update(item_type="food", template=template)
    for changes in [dict(price=0), dict(item_type="buff"), dict(template="no-such-template"),
                    dict(effects={"minigame_gold": 5000}), dict(version=2), dict(template=None)]:
        assert client.post(ADMIN + "/items", headers=admin, json={**data, **changes}).status_code == 422
    assert not list(tmp_path.glob("*.webp"))


def test_image_key_is_not_a_path_and_only_canonical_types_are_accepted(store, tmp_path, monkeypatch):
    client, factory, _, (admin, *_rest) = store
    monkeypatch.setattr(settings, "shop_media_dir", tmp_path)
    for key in ["../photo", "x" * 32, "photo.svg", "/etc/hosts", "0" * 31]:
        with pytest.raises(shop_media.HTTPException):
            shop_media.path(key)
    assert client.post(ADMIN + "/preview", headers=admin, content=image("JPEG")[:-61]).status_code == 422
    data = payload("tamper-proof")
    data["image"] = b64encode(b"<svg/>").decode()
    assert client.post(ADMIN + "/items", headers=admin, json=data).status_code == 422
    assert not list(tmp_path.glob("*.webp"))
