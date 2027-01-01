"""Add optional study companions."""

import sqlalchemy as sa
from alembic import op

revision = "0035"
down_revision = "0034"
branch_labels = None
depends_on = None


def upgrade():
    if sa.inspect(op.get_bind()).has_table("user_pets"):
        return
    op.create_table(
        "user_pets",
        sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
        sa.Column("species", sa.String(3), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("enabled_since", sa.DateTime(timezone=True)),
        sa.Column("exp", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("satiety", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("satiety_date", sa.Date()),
        sa.Column("last_fed_date", sa.Date()),
        sa.Column("last_study_date", sa.Date()),
        sa.CheckConstraint("species IN ('cat', 'dog')", name="ck_user_pets_species"),
        sa.CheckConstraint("exp >= 0 AND satiety >= 0", name="ck_user_pets_progress"),
    )


def downgrade():
    raise RuntimeError("Archive companion progress before removing its schema.")
