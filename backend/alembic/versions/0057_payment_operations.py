"""MoMo polling schedule and aggregated operational counters."""
from alembic import op
import sqlalchemy as sa

revision = "0057"
down_revision = "0056"
branch_labels = depends_on = None


def upgrade():
    db = op.get_bind()
    if not sa.inspect(db).has_table("payment_checks"):
        op.create_table(
            "payment_checks",
            sa.Column("order_code", sa.String(32), sa.ForeignKey("ai_orders.code"), primary_key=True),
            sa.Column("next_check", sa.DateTime(timezone=True), nullable=False),
            sa.Column("checked_at", sa.DateTime(timezone=True)),
            sa.Column("outcome", sa.String(32)),
            sa.Column("gateway_amount", sa.BigInteger()),
            sa.Column("issue", sa.String(40)),
            sa.Column("checkout_until", sa.DateTime(timezone=True)),
        )
    if not sa.inspect(db).has_table("unmatched_payments"):
        op.create_table(
            "unmatched_payments",
            sa.Column("provider", sa.String(12), primary_key=True),
            sa.Column("order_code", sa.String(32), primary_key=True),
            sa.Column("amount", sa.BigInteger(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        )
    if not sa.inspect(db).has_table("payment_metrics"):
        op.create_table(
            "payment_metrics",
            sa.Column("bucket", sa.String(60), primary_key=True),
            sa.Column("total", sa.Integer(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        )
    for table, columns in (("payment_checks", ("next_check", "issue")), ("payment_metrics", ("created_at",))):
        indexes = {i["name"] for i in sa.inspect(db).get_indexes(table)}
        for col in columns:
            name = f"ix_{table}_{col}"
            if name not in indexes:
                op.create_index(name, table, [col])


def downgrade():
    raise RuntimeError("Preserve reconciliation history and pending work.")
