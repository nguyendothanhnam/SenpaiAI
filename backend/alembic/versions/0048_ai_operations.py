"""Provider cost and deployment controls."""

import sqlalchemy as sa
from alembic import op

from app.models.database import AiOperationsState, AiSpendMonth, AuthAttemptWindow

revision = "0048"
down_revision = "0047"
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    for model in (AiOperationsState, AiSpendMonth, AuthAttemptWindow):
        model.__table__.create(bind, checkfirst=True)
    additions = {
        "ai_usage_events": [
            sa.Column("estimated_cost_microusd", sa.BigInteger()),
            sa.Column("cache_hit", sa.Boolean(), nullable=False, server_default=sa.false()),
        ],
        "ai_usage_daily": [
            sa.Column(name, sa.BigInteger(), nullable=False, server_default="0")
            for name in ("estimated_cost_microusd", "priced_calls", "cache_hits")
        ],
    }
    for table, columns in additions.items():
        present = {column["name"] for column in sa.inspect(bind).get_columns(table)}
        for column in columns:
            if column.name not in present:
                op.add_column(table, column)


def downgrade():
    raise RuntimeError("Archive AI operations records before removing revision 0048.")
