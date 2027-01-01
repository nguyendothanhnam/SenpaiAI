"""Add authoritative rounds, players, submissions, and match history."""

import sqlalchemy as sa
from alembic import op

revision = "0043"
down_revision = "0042"
branch_labels = None
depends_on = None


def when(name, nullable=True):
    return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable)


def integer(name, nullable=True):
    return sa.Column(name, sa.Integer(), nullable=nullable)


def owner():
    return sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False)


def room_code():
    return sa.Column("room_code", sa.String(8), sa.ForeignKey("minigame_rooms.code", ondelete="CASCADE"), nullable=False)


def upgrade():
    bind = op.get_bind()
    for table, additions in {
        "minigame_rooms": (
            sa.Column("game", sa.String(16)), sa.Column("mode", sa.String(12)), sa.Column("level", sa.String(2)),
            sa.Column("settings", sa.JSON()), sa.Column("status", sa.String(12)), integer("version"),
            integer("host_seat"), integer("match_number"), integer("current_round"), when("finished_at"),
            when("expires_at"), when("wake_at"), integer("winner_seat"), sa.Column("finish_reason", sa.String(20)),
        ),
        "minigame_room_players": (
            sa.Column("display_name", sa.String(64)), sa.Column("avatar", sa.JSON()), sa.Column("ready", sa.Boolean()),
            when("last_seen_at"), integer("score"), integer("rank"), integer("active_slot"), sa.Column("kicked", sa.Boolean()),
            integer("playing_match"),
        ),
    }.items():
        present = {col["name"] for col in sa.inspect(bind).get_columns(table)}
        for column in additions:
            if column.name not in present:
                op.add_column(table, column)
    if not sa.inspect(bind).has_table("minigame_room_rounds"):
        op.create_table(
            "minigame_room_rounds", sa.Column("id", sa.Integer(), primary_key=True), room_code(),
            integer("match_number", False), integer("number", False),
            sa.Column("public", sa.JSON(), nullable=False), sa.Column("answer_key", sa.JSON(), nullable=False),
            when("starts_at", False), when("deadline_at", False), when("ended_at"),
            sa.UniqueConstraint("room_code", "match_number", "number", name="uq_minigame_room_round"),
        )
    if not sa.inspect(bind).has_table("minigame_room_answers"):
        op.create_table(
            "minigame_room_answers", sa.Column("id", sa.Integer(), primary_key=True), owner(),
            sa.Column("round_id", sa.Integer(), sa.ForeignKey("minigame_room_rounds.id", ondelete="CASCADE"), nullable=False),
            sa.Column("player_id", sa.Integer(), sa.ForeignKey("minigame_room_players.id", ondelete="CASCADE"), nullable=False),
            sa.Column("submission", sa.JSON(), nullable=False), when("received_at", False),
            sa.Column("correct", sa.Boolean(), nullable=False), integer("score", False), integer("attempts", False),
            sa.UniqueConstraint("round_id", "player_id", name="uq_minigame_room_answer"),
        )
    if not sa.inspect(bind).has_table("minigame_room_results"):
        op.create_table(
            "minigame_room_results", sa.Column("id", sa.Integer(), primary_key=True), room_code(), owner(),
            integer("match_number", False), sa.Column("game", sa.String(16), nullable=False),
            sa.Column("level", sa.String(2), nullable=False), integer("score", False), integer("rank", False),
            integer("correct_count", False), integer("average_ms"), sa.Column("outcome", sa.String(20), nullable=False),
            when("finished_at", False),
            sa.UniqueConstraint("room_code", "match_number", "user_id", name="uq_minigame_room_result"),
        )
    for table, name, columns, unique in (
        ("minigame_rooms", "ix_minigame_rooms_status", ["status"], False),
        ("minigame_room_players", "uq_minigame_room_active_player", ["user_id", "active_slot"], True),
        ("minigame_room_answers", "ix_minigame_room_answers_user_id", ["user_id"], False),
        ("minigame_room_results", "ix_minigame_room_results_user_id", ["user_id"], False),
    ):
        if name not in {index["name"] for index in sa.inspect(bind).get_indexes(table)}:
            op.create_index(name, table, columns, unique=unique)


def downgrade():
    raise RuntimeError("Archive room match history before removing revision 0043.")
