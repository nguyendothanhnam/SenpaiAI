"""Add AI plan versions, access grants, assignments and token usage."""

import sqlalchemy as sa
from alembic import op

revision = "0044"
down_revision = "0043"
branch_labels = None
depends_on = None


def owner(primary_key=False):
    return sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"),
                     primary_key=primary_key, nullable=False)


def upgrade():
    bind = op.get_bind()
    if not sa.inspect(bind).has_table("ai_admins"):
        op.create_table("ai_admins", owner(primary_key=True))
    if not sa.inspect(bind).has_table("ai_plan_versions"):
        op.create_table(
            "ai_plan_versions",
            sa.Column("plan_code", sa.String(32), primary_key=True),
            sa.Column("version", sa.Integer(), primary_key=True),
            sa.Column("monthly_limit", sa.Integer()),
            sa.Column("published_at", sa.DateTime(timezone=True), nullable=False),
        )
    if not sa.inspect(bind).has_table("ai_plan_assignments"):
        op.create_table(
            "ai_plan_assignments", owner(primary_key=True),
            sa.Column("plan_code", sa.String(32), nullable=False),
            sa.Column("assigned_at", sa.DateTime(timezone=True), nullable=False),
        )
    if not sa.inspect(bind).has_table("ai_token_usage"):
        op.create_table(
            "ai_token_usage", sa.Column("id", sa.Uuid(), primary_key=True), owner(),
            sa.Column("period", sa.Date(), nullable=False),
            sa.Column("started_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("plan_code", sa.String(32), nullable=False),
            sa.Column("plan_version", sa.Integer(), nullable=False),
            sa.Column("provider", sa.String(16), nullable=False),
            sa.Column("reserved_tokens", sa.Integer(), nullable=False),
            sa.Column("input_tokens", sa.Integer()),
            sa.Column("output_tokens", sa.Integer()),
            sa.Column("charged_tokens", sa.BigInteger(), nullable=False),
            sa.Column("status", sa.String(16), nullable=False),
        )
    index = "ix_ai_token_usage_user_period"
    if index not in {item["name"] for item in sa.inspect(bind).get_indexes("ai_token_usage")}:
        op.create_index(index, "ai_token_usage", ["user_id", "period"])


def downgrade():
    raise RuntimeError("Archive AI plans and token usage before removing revision 0044.")
