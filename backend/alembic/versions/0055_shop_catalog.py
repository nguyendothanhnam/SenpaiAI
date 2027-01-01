"""Keep SKU history independent from live products."""
from alembic import op
import sqlalchemy as sa

revision = "0055"
down_revision = "0054"
branch_labels = depends_on = None


def upgrade():
    from app.models.database import GoldShopCode, GoldShopContent, ShopUploadQuota
    from app.services.gold_shop import seed

    conn = op.get_bind()
    for model in (GoldShopCode, GoldShopContent, ShopUploadQuota):
        model.__table__.create(conn, checkfirst=True)
    seed(conn)
    legacy = [fk for fk in sa.inspect(conn).get_foreign_keys("gold_shop_changes")
              if fk["referred_table"] == "gold_shop_items"]
    if legacy:
        names = {"fk": "fk_%(table_name)s_%(column_0_name)s"}
        with op.batch_alter_table("gold_shop_changes", naming_convention=names) as changes:
            for fk in legacy:
                changes.drop_constraint(fk["name"] or "fk_gold_shop_changes_item_type", type_="foreignkey")
            changes.create_foreign_key("fk_gold_change_code", "gold_shop_codes",
                                       ["item_type", "item_id"], ["item_type", "item_id"])


def downgrade():
    raise RuntimeError("Deleted products can have retained price history")
