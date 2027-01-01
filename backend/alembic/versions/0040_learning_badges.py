"""Store awarded learning badges, viewed status and up to three ordered pins."""

import sqlalchemy as sa
from alembic import op

revision = "0040"
down_revision = "0039"
branch_labels = None
depends_on = None


def upgrade():
    if sa.inspect(op.get_bind()).has_table("user_badges"):
        return
    op.create_table(
        "user_badges",
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("badge_code", sa.String(32), primary_key=True),
        sa.Column("tier", sa.String(8), primary_key=True),
        sa.Column("earned_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("progress_snapshot", sa.JSON(), nullable=False),
        sa.Column("coins_granted", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("seen_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("pin_slot", sa.Integer(), nullable=True),
        sa.CheckConstraint("tier IN ('bronze', 'silver', 'gold')", name="ck_user_badge_tier"),
        sa.CheckConstraint("pin_slot BETWEEN 1 AND 3", name="ck_user_badge_pin_slot"),
        sa.CheckConstraint("coins_granted >= 0", name="ck_user_badge_coins"),
        sa.UniqueConstraint("user_id", "pin_slot", name="uq_user_badge_pin_slot"),
    )


def downgrade():
    raise RuntimeError("Archive user badges before removing the achievement schema.")
