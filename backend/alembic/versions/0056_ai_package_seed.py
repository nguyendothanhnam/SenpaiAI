"""Preserve the policy of existing Free v1 accounts without changing assignments."""
from alembic import op
import sqlalchemy as sa

revision = "0056"
down_revision = "0055"
branch_labels = depends_on = None


def upgrade():
    db = op.get_bind()
    if "initial_defaults" not in {c["name"] for c in sa.inspect(db).get_columns("ai_package_versions")}:
        op.add_column("ai_package_versions", sa.Column("initial_defaults", sa.JSON()))
    if not sa.inspect(db).has_table("ai_free_policy_snapshots"):
        op.create_table(
            "ai_free_policy_snapshots",
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE"), primary_key=True),
            sa.Column("previous", sa.JSON(), nullable=False),
        )


def downgrade():
    raise RuntimeError("Retain existing account entitlements when reverting the application.")
