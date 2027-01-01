"""Recognize settled refunds on the actual settlement day."""

import sqlalchemy as sa
from alembic import op

revision = "0051"
down_revision = "0050"
branch_labels = depends_on = None


def upgrade():
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if "settled_at" not in {c["name"] for c in inspector.get_columns("ai_refunds")}:
        op.add_column("ai_refunds", sa.Column("settled_at", sa.DateTime(timezone=True)))
    if not any(i["name"] == "ix_ai_refunds_settled_at" for i in inspector.get_indexes("ai_refunds")):
        op.create_index("ix_ai_refunds_settled_at", "ai_refunds", ["settled_at"])
    # 0050 allows only one unresolved refund per order. Pair successes with their
    # logged confirmations in sequence, leaving ambiguous histories undated.
    op.execute("""
        WITH refunds AS (
            SELECT id, order_code, created_at,
                   row_number() OVER (PARTITION BY order_code ORDER BY created_at, id) AS seq,
                   count(*) OVER (PARTITION BY order_code) AS n
            FROM ai_refunds WHERE state = 'succeeded'
        ), confirmations AS (
            SELECT order_code, created_at,
                   row_number() OVER (PARTITION BY order_code ORDER BY id) AS seq,
                   count(*) OVER (PARTITION BY order_code) AS n
            FROM ai_order_events WHERE kind = 'refund_settled'
        ), matches AS (
            SELECT r.id, c.created_at FROM refunds r JOIN confirmations c
                ON r.order_code = c.order_code AND r.seq = c.seq AND r.n = c.n
            WHERE c.created_at >= r.created_at
        )
        UPDATE ai_refunds SET settled_at = (SELECT created_at FROM matches WHERE matches.id = ai_refunds.id)
        WHERE settled_at IS NULL AND id IN (SELECT id FROM matches)
    """)


def downgrade():
    raise RuntimeError("Preserve refund settlement timestamps and financial history.")
