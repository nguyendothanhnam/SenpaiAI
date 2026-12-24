"""Add server roles, AI telemetry, daily aggregates and administrative audit."""

from alembic import op
import sqlalchemy as sa

revision = "0045"
down_revision = "0044"
branch_labels = None
depends_on = None


def user_ref(name="user_id", *, primary=False, ondelete="CASCADE"):
    return sa.Column(name, sa.Integer(), sa.ForeignKey("users.id", ondelete=ondelete), primary_key=primary)


def dimensions():
    return {"feature": sa.String(64), "provider": sa.String(24), "model": sa.String(128)}


def upgrade():
    bind = op.get_bind()
    columns = {column["name"] for column in sa.inspect(bind).get_columns("users")}
    if "role" not in columns:
        op.add_column("users", sa.Column("role", sa.String(12), nullable=False, server_default="user"))
    if "ai_locked" not in columns:
        op.add_column("users", sa.Column("ai_locked", sa.Boolean(), nullable=False, server_default=sa.false()))
    if not sa.inspect(bind).has_table("ai_usage_events"):
        op.create_table(
            "ai_usage_events", sa.Column("id", sa.Uuid(), primary_key=True), user_ref(),
            sa.Column("day", sa.Date(), nullable=False), sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
            *(sa.Column(name, kind, nullable=False) for name, kind in dimensions().items()),
            sa.Column("input_tokens", sa.Integer(), nullable=False), sa.Column("output_tokens", sa.Integer(), nullable=False),
            sa.Column("estimated", sa.Boolean(), nullable=False), sa.Column("duration_ms", sa.Integer(), nullable=False),
            sa.Column("outcome", sa.String(16), nullable=False), sa.Column("error_type", sa.String(32)),
        )
    if not sa.inspect(bind).has_table("ai_usage_daily"):
        op.create_table(
            "ai_usage_daily", sa.Column("day", sa.Date(), primary_key=True),
            sa.Column("owner_key", sa.Integer(), primary_key=True),
            *(sa.Column(name, kind, primary_key=True) for name, kind in dimensions().items()), user_ref(),
            *(sa.Column(name, sa.BigInteger(), nullable=False)
              for name in ("input_tokens", "output_tokens", "calls", "failures", "timeouts", "estimates")),
        )
    if not sa.inspect(bind).has_table("admin_access_guard"):
        op.create_table("admin_access_guard", sa.Column("id", sa.Integer(), primary_key=True),
                        sa.Column("revision", sa.Integer(), nullable=False))
    op.execute("INSERT INTO admin_access_guard (id, revision) SELECT 1, 0 "
               "WHERE NOT EXISTS (SELECT 1 FROM admin_access_guard WHERE id = 1)")
    if not sa.inspect(bind).has_table("admin_read_windows"):
        op.create_table("admin_read_windows", user_ref("admin_id", primary=True), sa.Column("minute", sa.BigInteger(), nullable=False),
                        sa.Column("requests", sa.Integer(), nullable=False))
    if not sa.inspect(bind).has_table("admin_actions"):
        op.create_table(
            "admin_actions", sa.Column("id", sa.Uuid(), primary_key=True),
            user_ref("actor_id", ondelete="SET NULL"), user_ref("target_id", ondelete="SET NULL"),
            sa.Column("actor_label", sa.String(128)),
            sa.Column("source", sa.String(24), nullable=False), sa.Column("action", sa.String(32), nullable=False),
            sa.Column("before", sa.JSON()), sa.Column("after", sa.JSON()),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        )
    elif "actor_label" not in {column["name"] for column in sa.inspect(bind).get_columns("admin_actions")}:
        op.add_column("admin_actions", sa.Column("actor_label", sa.String(128)))
    for table, name, fields in (
        ("ai_usage_events", "ix_ai_usage_events_user_time", ["user_id", "started_at"]),
        ("ai_usage_events", "ix_ai_usage_events_day_time", ["day", "started_at"]),
        ("ai_usage_daily", "ix_ai_usage_daily_user_day", ["user_id", "day"]),
    ):
        if name not in {index["name"] for index in sa.inspect(bind).get_indexes(table)}:
            op.create_index(name, table, fields)


def downgrade():
    raise RuntimeError("Archive AI observability and administrative audit data before removing revision 0045.")
