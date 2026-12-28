"""Gold catalog shared by browsing, checkout, admin editing and the insert-only seed."""
from datetime import datetime, timezone

from sqlalchemy import func, inspect, select, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert

from ..core.rewards_config import SHOP_CATALOG
from ..models.database import GoldShopCode as SKU, GoldShopContent, GoldShopItem as Item, UserUnlockedItem as Unlock

CLASSIC = ("theme", "classic")
GROUPS = {"theme": "themes", "background": "backgrounds"}


def defaults():
    for kind, group in GROUPS.items():
        for order, entry in enumerate(SHOP_CATALOG[group], 1):
            prefix = f"{group}.{entry['id']}"
            yield dict(item_type=kind, item_id=entry["id"], price=entry["price"],
                       display_order=order * 10, for_sale=True, name_key=prefix + ".name",
                       description_key=prefix + ".description", unlock_condition=entry.get("unlock_condition"))


def seed(connection):
    """Join the caller's transaction. Concurrent runs only insert missing SKUs."""
    if not inspect(connection).has_table(Item.__tablename__):
        raise RuntimeError("Apply the Gold shop migration first")
    table = Item.__table__
    seen = set(connection.execute(select(table.c.item_type, table.c.item_id)).all())
    new = [x for x in defaults() if (x["item_type"], x["item_id"]) not in seen]
    insert = sqlite_insert if connection.dialect.name == "sqlite" else pg_insert
    if inspect(connection).has_table(SKU.__tablename__):
        keys = seen | {(x["item_type"], x["item_id"]) for x in new}
        if keys:
            connection.execute(insert(SKU.__table__).values([
                {"item_type": kind, "item_id": code} for kind, code in sorted(keys)
            ]).on_conflict_do_nothing())
    if not new:
        return 0
    receipts = {}
    if inspect(connection).has_table(Unlock.__tablename__):
        receipts = {(kind, code): int(amount) for kind, code, amount in connection.execute(
            select(Unlock.item_type, Unlock.item_id, func.sum(Unlock.price_paid))
            .group_by(Unlock.item_type, Unlock.item_id))}
    for row in new:
        row["revenue"] = receipts.get((row["item_type"], row["item_id"]), 0)
    return connection.execute(insert(table).values(new).on_conflict_do_nothing(
        index_elements=["item_type", "item_id"])).rowcount


def available(db):
    return inspect(db.connection()).has_table(Item.__tablename__)


def rows(db):
    # The settings file is also used on installations awaiting the migration.
    result = {(v["item_type"], v["item_id"]): Item(**v, version=1, revenue=0) for v in defaults()}
    if available(db):
        for row in db.scalars(select(Item).order_by(Item.item_type, Item.display_order, Item.item_id)):
            result[row.item_type, row.item_id] = row
    return sorted(result.values(), key=lambda r: (r.item_type, r.display_order, r.item_id))


def find(db, kind, code, *, purchase=False):
    if not available(db):
        return next((row for row in rows(db) if (row.item_type, row.item_id) == (kind, code)), None)
    key = (kind, code)
    if purchase:
        # SQLite ignores FOR UPDATE. Claim the write slot before checking the price.
        if db.get_bind().dialect.name == "sqlite":
            db.execute(update(Item).where(Item.item_type == kind, Item.item_id == code)
                       .values(version=Item.version).execution_options(synchronize_session=False))
        row = db.get(Item, key, populate_existing=True, with_for_update=True)
        if not row:
            seed(db.connection())
            row = db.get(Item, key, populate_existing=True, with_for_update=True)
        return row
    return db.get(Item, key) or next((row for row in rows(db) if (row.item_type, row.item_id) == key), None)


def utc(value):
    if value is None:
        return None
    return value.astimezone(timezone.utc) if value.tzinfo else value.replace(tzinfo=timezone.utc)


def stamp(value):
    return utc(value).isoformat() if value else None


def effective(row, now):
    if row.sale_price is not None and utc(row.sale_start) <= now < utc(row.sale_end):
        return row.sale_price
    return row.price


def view(row, now):
    return dict(item_id=row.item_id, item_type=row.item_type, name_key=row.name_key, description_key=row.description_key,
                price=row.price, for_sale=row.for_sale, display_order=row.display_order, version=row.version,
                sale_price=row.sale_price, sale_start=stamp(row.sale_start), sale_end=stamp(row.sale_end),
                effective_price=effective(row, now))


def catalog(db, profile, unlocked):
    from ..core.rewards_config import catalog_item
    now = datetime.now(timezone.utc)
    output = {key: [] for key in GROUPS.values()}
    details = content_map(db)
    for row in rows(db):
        kind, code = row.item_type, row.item_id
        if kind not in GROUPS:
            continue
        key = GROUPS[kind]
        owned = code in unlocked[key]
        active = profile.active_theme_id if kind == "theme" else profile.active_background_id
        info = details.get(code)
        if info and info.status == "draft":
            continue
        if not row.for_sale and not owned:
            continue
        presentation = catalog_item(kind, code) or {"id": code, "name": code}
        if info:
            presentation = {"id": code, "name": info.translations["vi"]["name"], **presentation_data(info)}
        output[key].append({**presentation, "item_type": kind, "name_key": row.name_key,
                            "description_key": row.description_key, "for_sale": row.for_sale,
                            "price": effective(row, now), "base_price": row.price, "version": row.version,
                            "owned": owned, "equipped": active == code})
    return output


def content_map(db):
    if not inspect(db.connection()).has_table(GoldShopContent.__tablename__):
        return {}
    return {row.item_id: row for row in db.scalars(select(GoldShopContent))}


def presentation_data(info):
    return {"translations": info.translations, "image_key": info.image_key, "template": info.template}


def mark_purchase(db, row):
    # The SKU survives account erasure, even when a zero-price claim has no ledger debit.
    if inspect(db.connection()).has_table(SKU.__tablename__):
        db.execute(update(SKU).where(SKU.item_type == row.item_type, SKU.item_id == row.item_id)
                   .values(purchased=True))
