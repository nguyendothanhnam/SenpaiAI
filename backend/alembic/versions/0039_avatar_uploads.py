"""Track uploaded avatars, their upload limits, and pending file deletions."""

import sqlalchemy as sa
from alembic import op

revision = "0039"
down_revision = "0038"
branch_labels = None
depends_on = None


def user_columns():
    return (
        sa.Column("avatar_upload_key", sa.String(32), nullable=True),
        sa.Column("avatar_upload_window_at", sa.Integer(), nullable=True),
        sa.Column("avatar_upload_attempts", sa.Integer(), nullable=True),
    )


def upgrade():
    inspector = sa.inspect(op.get_bind())
    existing = {column["name"] for column in inspector.get_columns("users")}
    for column in user_columns():
        if column.name not in existing:
            op.add_column("users", column)

    if not inspector.has_table("avatar_media"):
        op.create_table(
            "avatar_media",
            sa.Column("key", sa.String(32), primary_key=True),
            sa.Column("delete_after", sa.DateTime(timezone=True), nullable=True),
        )
    if "ix_avatar_media_delete_after" not in {index["name"] for index in sa.inspect(op.get_bind()).get_indexes("avatar_media")}:
        op.create_index("ix_avatar_media_delete_after", "avatar_media", ["delete_after"])


def downgrade():
    raise RuntimeError("Remove uploaded avatars and archive their metadata before rolling back revision 0039.")
