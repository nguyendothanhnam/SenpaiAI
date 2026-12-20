"""Add optional avatar preferences to the user's own record."""

import sqlalchemy as sa
from alembic import op

revision = "0038"
down_revision = "0037"
branch_labels = None
depends_on = None


def columns():
    return (
        sa.Column("avatar_type", sa.String(12), nullable=True),
        sa.Column("avatar_code", sa.String(32), nullable=True),
        sa.Column("avatar_color", sa.String(16), nullable=True),
        sa.Column("avatar_updated_at", sa.DateTime(timezone=True), nullable=True),
    )


def upgrade():
    existing = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("users")}
    for column in columns():
        if column.name not in existing:
            op.add_column("users", column)


def downgrade():
    existing = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("users")}
    with op.batch_alter_table("users") as batch:
        for column in reversed(columns()):
            if column.name in existing:
                batch.drop_column(column.name)
