"""Persist the server-wide AI quota mode."""

import sqlalchemy as sa
from alembic import op

revision = "0049"
down_revision = "0048"
branch_labels = None
depends_on = None


def upgrade():
    columns = {item["name"] for item in sa.inspect(op.get_bind()).get_columns("ai_operations_state")}
    if "quota_mode" not in columns:
        op.add_column("ai_operations_state", sa.Column("quota_mode", sa.String(8)))


def downgrade():
    raise RuntimeError("Archive the AI quota mode before removing revision 0049.")
