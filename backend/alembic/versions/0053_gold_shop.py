"""Editable gold catalog. Keep ownership and recorded charges in place."""
from alembic import op
import sqlalchemy as sa

revision = "0053"
down_revision = "0052"
branch_labels = depends_on = None


def upgrade():
    from app.models.database import GoldShopItem, GoldShopChange
    from app.services.gold_shop import seed

    conn = op.get_bind()
    # Also supports databases bootstrapped with Base.metadata.create_all.
    for model in (GoldShopItem, GoldShopChange):
        model.__table__.create(conn, checkfirst=True)
    seed(conn)


def downgrade():
    raise RuntimeError("gold_catalog_history_requires_explicit_rollback")
