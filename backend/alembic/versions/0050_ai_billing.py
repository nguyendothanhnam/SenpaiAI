"""Sandbox billing and immutable commercial terms. Preserve legacy assignments."""

from alembic import op
from sqlalchemy import (BigInteger, Boolean, CheckConstraint, Column, DateTime, ForeignKey,
                        ForeignKeyConstraint, Index, Integer, JSON, String, UniqueConstraint,
                        false, inspect, text as sa_text, true)

revision = "0050"
down_revision = "0049"
branch_labels = depends_on = None


def upgrade():
    bind = op.get_bind()
    inspector = inspect(bind)
    table = "ai_package_versions"
    columns = {c["name"] for c in inspector.get_columns(table)}
    terms = [
        Column("price_vnd", BigInteger, nullable=False, server_default="0"),
        Column("term_count", Integer, nullable=False, server_default="1"),
        Column("term_unit", String(8), nullable=False, server_default="month"),
        Column("display_name", String(100), nullable=False, server_default=""),
        Column("benefits", String(1000), nullable=False, server_default=""),
        Column("tier", Integer, nullable=False, server_default="0"),
        Column("for_sale", Boolean, nullable=False, server_default=false()),
        Column("offer_key", String(64)),
    ]
    for col in terms:
        if col.name not in columns:
            op.add_column(table, col)
    if not any(c["column_names"] == ["offer_key"] for c in [
            *inspector.get_unique_constraints(table), *[i for i in inspector.get_indexes(table) if i["unique"]]]):
        op.create_index("uq_ai_offer_key", table, ["offer_key"], unique=True)
    if "source" not in {c["name"] for c in inspector.get_columns("ai_package_assignments")}:
        op.add_column("ai_package_assignments", Column("source", String(12), nullable=False, server_default="admin"))
    if not inspector.has_table("ai_orders"):
        op.create_table("ai_orders",
            Column("code", String(32), primary_key=True),
            Column("user_id", Integer, ForeignKey("users.id", ondelete="SET NULL")),
            Column("request_key", String(64)),
            Column("package_code", String(32), nullable=False),
            Column("version", Integer, nullable=False),
            Column("amount", BigInteger, nullable=False),
            Column("currency", String(3), nullable=False, server_default="VND"),
            Column("provider", String(12), nullable=False),
            Column("sandbox", Boolean, nullable=False, server_default=true()),
            Column("state", String(24), nullable=False),
            Column("created_at", DateTime(timezone=True), nullable=False),
            Column("expires_at", DateTime(timezone=True), nullable=False),
            Column("paid_at", DateTime(timezone=True)),
            Column("review", String(40), index=True),
            ForeignKeyConstraint(["package_code", "version"], ["ai_package_versions.package_code", "ai_package_versions.number"]),
            UniqueConstraint("user_id", "request_key"),
            CheckConstraint("amount >= 0 AND currency = 'VND'"),
            CheckConstraint("state IN ('created','pending','paid','failed','cancelled','expired','partially_refunded','refunded')"),
            Index("ix_ai_order_due", "state", "expires_at"),
            Index("ix_ai_order_owner", "user_id", "created_at"),
            Index("uq_ai_pending_plan", "user_id", "package_code", unique=True,
                  postgresql_where=sa_text("state IN ('created','pending')"), sqlite_where=sa_text("state IN ('created','pending')")),
        )
    if not inspector.has_table("ai_payments"):
        op.create_table("ai_payments",
            Column("id", Integer, primary_key=True),
            Column("order_code", String(32), ForeignKey("ai_orders.code"), nullable=False, index=True),
            Column("provider", String(12), nullable=False),
            Column("transaction_id", String(64), nullable=False),
            Column("amount", BigInteger, nullable=False),
            Column("currency", String(3), nullable=False),
            Column("state", String(24), nullable=False),
            Column("signature_valid", Boolean, nullable=False),
            Column("summary", JSON, nullable=False),
            Column("created_at", DateTime(timezone=True), nullable=False),
            UniqueConstraint("provider", "transaction_id"),
        )
    if not inspector.has_table("ai_order_events"):
        op.create_table("ai_order_events",
            Column("id", Integer, primary_key=True),
            Column("order_code", String(32), ForeignKey("ai_orders.code"), nullable=False, index=True),
            Column("kind", String(40), nullable=False),
            Column("before", String(24)),
            Column("after", String(24), nullable=False),
            Column("created_at", DateTime(timezone=True), nullable=False),
        )
    if not inspector.has_table("ai_subscriptions"):
        op.create_table("ai_subscriptions",
            Column("id", Integer, primary_key=True),
            Column("user_id", Integer, ForeignKey("users.id", ondelete="SET NULL")),
            Column("package_code", String(32), nullable=False),
            Column("version", Integer),
            Column("starts_at", DateTime(timezone=True), nullable=False),
            Column("ends_at", DateTime(timezone=True)),
            Column("grace_until", DateTime(timezone=True)),
            Column("state", String(16), nullable=False),
            Column("source", String(12), nullable=False),
            Column("order_code", String(32), ForeignKey("ai_orders.code"), unique=True),
            Column("renewed_from", Integer, ForeignKey("ai_subscriptions.id")),
            Column("assignment_id", Integer, ForeignKey("ai_package_assignments.id", ondelete="SET NULL"), unique=True),
            ForeignKeyConstraint(["package_code", "version"], ["ai_package_versions.package_code", "ai_package_versions.number"]),
            Index("ix_ai_subscription_owner", "user_id", "starts_at"),
            Index("ix_ai_subscription_due", "state", "ends_at"),
        )
    if not inspector.has_table("ai_refunds"):
        op.create_table("ai_refunds",
            Column("id", String(32), primary_key=True),
            Column("order_code", String(32), ForeignKey("ai_orders.code"), nullable=False, index=True),
            Column("request_key", String(64), nullable=False, unique=True),
            Column("amount", BigInteger, nullable=False),
            Column("reason", String(500), nullable=False),
            Column("actor_id", Integer, ForeignKey("users.id", ondelete="SET NULL")),
            Column("state", String(16), nullable=False),
            Column("created_at", DateTime(timezone=True), nullable=False),
            CheckConstraint("amount > 0"),
        )
    if not inspector.has_table("ai_order_requests"):
        op.create_table("ai_order_requests",
            Column("user_id", Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
            Column("request_key", String(64), primary_key=True),
            Column("order_code", String(32), ForeignKey("ai_orders.code"), nullable=False),
            Column("created_at", DateTime(timezone=True), nullable=False, index=True),
        )
    # Preserve legacy administrative grants, including floating versions and open-ended windows.
    op.execute("""INSERT INTO ai_subscriptions
                 (user_id, package_code, version, starts_at, ends_at, state, source, assignment_id)
                 SELECT a.user_id, a.package_code, a.pinned_version, a.starts_at, a.ends_at,
                        CASE WHEN a.ends_at <= CURRENT_TIMESTAMP THEN 'expired'
                             WHEN a.starts_at > CURRENT_TIMESTAMP THEN 'scheduled' ELSE 'active' END,
                        'admin', a.id
                 FROM ai_package_assignments a
                 WHERE a.source='admin' AND NOT EXISTS
                   (SELECT 1 FROM ai_subscriptions s WHERE s.assignment_id=a.id)""")
    if bind.dialect.name == "sqlite":
        changed = " OR ".join(f"OLD.{c.name} IS NOT NEW.{c.name}" for c in terms)
        op.execute(f"""CREATE TRIGGER IF NOT EXISTS ai_price_guard BEFORE UPDATE ON ai_package_versions
                       WHEN {changed} BEGIN SELECT RAISE(ABORT, 'immutable_offer'); END;""")
    elif bind.dialect.name == "postgresql":
        changed = " OR ".join(f"OLD.{c.name} IS DISTINCT FROM NEW.{c.name}" for c in terms)
        op.execute(f"""CREATE OR REPLACE FUNCTION guard_ai_price() RETURNS trigger AS $$
                       BEGIN IF {changed} THEN RAISE EXCEPTION 'immutable_offer'; END IF;
                       RETURN NEW; END; $$ LANGUAGE plpgsql""")
        if not bind.scalar(sa_text("""SELECT 1 FROM pg_trigger WHERE tgname='ai_price_guard'
                                      AND tgrelid='ai_package_versions'::regclass""")):
            op.execute("""CREATE TRIGGER ai_price_guard BEFORE UPDATE ON ai_package_versions
                          FOR EACH ROW EXECUTE FUNCTION guard_ai_price()""")


def downgrade():
    raise RuntimeError("Preserve financial records. Restore an archived schema separately.")
