"""Per-order agreement, seller snapshot, receipt and support state."""
from alembic import op
import sqlalchemy as sa

revision = "0058"
down_revision = "0057"
branch_labels = depends_on = None


def upgrade():
    db = op.get_bind()
    table = "order_records"
    columns = [
        sa.Column("policy_version", sa.String(80)),
        sa.Column("accepted_at", sa.DateTime(timezone=True)),
        sa.Column("language", sa.String(2)),
        sa.Column("publication", sa.JSON()),
        sa.Column("buyer", sa.JSON()),
        sa.Column("receipt_number", sa.String(40)),
        sa.Column("review_after", sa.DateTime(timezone=True)),
        sa.Column("support_key", sa.String(64)),
        sa.Column("support_at", sa.DateTime(timezone=True)),
        sa.Column("support_status", sa.String(24)),
    ]
    if not sa.inspect(db).has_table(table):
        op.create_table(table, sa.Column("order_code", sa.String(32), sa.ForeignKey("ai_orders.code"),
                                         primary_key=True), *columns)
    else:
        existing = {c["name"] for c in sa.inspect(db).get_columns(table)}
        for col in columns:
            if col.name not in existing:
                op.add_column(table, col)
    # No fictional buyer, consent date or seller for pre-migration purchases.
    op.execute(sa.text("""
        INSERT INTO order_records (order_code, receipt_number)
        SELECT code, 'BN-' || code FROM ai_orders
        WHERE NOT EXISTS (SELECT 1 FROM order_records WHERE order_code=ai_orders.code)
    """))
    op.execute(sa.text("UPDATE order_records SET receipt_number='BN-' || order_code WHERE receipt_number IS NULL"))
    inspector = sa.inspect(db)
    for key in ["receipt_number", "review_after"]:
        if not any(index["column_names"] == [key] for index in inspector.get_indexes(table)):
            op.create_index("ix_order_records_" + key, table, [key], unique=key == "receipt_number")


def downgrade():
    raise RuntimeError("Preserve consent and financial records.")
