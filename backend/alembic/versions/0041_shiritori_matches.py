"""Persist free-input Shiritori matches and idempotent actions."""

import sqlalchemy as sa
from alembic import op

revision = "0041"
down_revision = "0040"
branch_labels = None
depends_on = None


def upgrade():
    inspector = sa.inspect(op.get_bind())
    if not inspector.has_table("shiritori_matches"):
        op.create_table(
            "shiritori_matches",
            sa.Column("id", sa.String(36), primary_key=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("start_key", sa.String(36), nullable=False),
            sa.Column("level", sa.String(2), nullable=False),
            sa.Column("difficulty", sa.String(8), nullable=False),
            sa.Column("mode", sa.String(8), nullable=False),
            sa.Column("active_slot", sa.Integer(), nullable=True),
            sa.Column("state", sa.JSON(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("opens_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("deadline_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
            sa.UniqueConstraint("user_id", "start_key", name="uq_shiritori_match_start"),
            sa.UniqueConstraint("user_id", "active_slot", name="uq_shiritori_match_active"),
            sa.CheckConstraint("active_slot = 1", name="ck_shiritori_active_slot"),
            sa.CheckConstraint("mode IN ('practice', 'rewarded')", name="ck_shiritori_mode"),
            sa.CheckConstraint("difficulty IN ('easy', 'normal', 'hard')", name="ck_shiritori_difficulty"),
        )
    if not inspector.has_table("shiritori_actions"):
        op.create_table(
            "shiritori_actions",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("match_id", sa.String(36), sa.ForeignKey("shiritori_matches.id", ondelete="CASCADE"), nullable=False),
            sa.Column("request_key", sa.String(36), nullable=False),
            sa.Column("fingerprint", sa.String(64), nullable=False),
            sa.Column("kind", sa.String(8), nullable=False),
            sa.Column("response", sa.JSON(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.UniqueConstraint("match_id", "request_key", name="uq_shiritori_action_request"),
        )
    for table, index in (("shiritori_matches", "ix_shiritori_match_owner_time"),
                         ("shiritori_actions", "ix_shiritori_action_owner_time")):
        if index not in {item["name"] for item in sa.inspect(op.get_bind()).get_indexes(table)}:
            op.create_index(index, table, ["user_id", "created_at"])


def downgrade():
    raise RuntimeError("Archive Shiritori matches and action history before removing revision 0041.")
