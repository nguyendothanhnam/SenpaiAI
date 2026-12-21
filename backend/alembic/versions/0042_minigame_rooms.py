"""Persist multiplayer minigame rooms, players, and idempotent commands."""

import sqlalchemy as sa
from alembic import op

revision = "0042"
down_revision = "0041"
branch_labels = None
depends_on = None


def upgrade():
    inspector = sa.inspect(op.get_bind())
    if not inspector.has_table("minigame_rooms"):
        op.create_table(
            "minigame_rooms",
            sa.Column("code", sa.String(8), primary_key=True),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("starts_at", sa.DateTime(timezone=True)),
            sa.Column("questions", sa.JSON(), nullable=False),
        )
    if not inspector.has_table("minigame_room_players"):
        op.create_table(
            "minigame_room_players",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("room_code", sa.String(8), sa.ForeignKey("minigame_rooms.code", ondelete="CASCADE"), nullable=False),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
            sa.Column("seat", sa.Integer(), nullable=False),
            sa.Column("joined_at", sa.DateTime(timezone=True), nullable=False),
            sa.Column("left_at", sa.DateTime(timezone=True)),
            sa.Column("answers", sa.JSON(), nullable=False),
            sa.UniqueConstraint("room_code", "user_id", name="uq_minigame_room_player"),
            sa.UniqueConstraint("room_code", "seat", name="uq_minigame_room_seat"),
        )
    if not inspector.has_table("minigame_room_actions"):
        op.create_table(
            "minigame_room_actions",
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
            sa.Column("request_id", sa.String(36), primary_key=True),
            sa.Column("command", sa.JSON(), nullable=False),
            sa.Column("result", sa.JSON(), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        )
    for table, name, columns in (
        ("minigame_room_players", "ix_minigame_room_players_user_id", ["user_id"]),
        ("minigame_room_actions", "ix_minigame_room_action_owner_time", ["user_id", "created_at"]),
    ):
        if name not in {index["name"] for index in sa.inspect(op.get_bind()).get_indexes(table)}:
            op.create_index(name, table, columns)


def downgrade():
    raise RuntimeError("Archive multiplayer room data before removing revision 0042.")
