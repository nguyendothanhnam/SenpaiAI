"""Recoverable wallet sessions and server-side payment controls."""
from alembic import op
import sqlalchemy as sa

revision = "0059"
down_revision = "0058"
branch_labels = depends_on = None


def upgrade():
    db = op.get_bind()
    if not sa.inspect(db).has_table("payment_checks"):
        raise RuntimeError("payment_checks migration required")
    names = {c["name"] for c in sa.inspect(db).get_columns("payment_checks")}
    if "observed_txn" not in names:
        op.add_column("payment_checks", sa.Column("observed_txn", sa.String(64)))
    if "wallet_session" not in names:
        op.add_column("payment_checks", sa.Column("wallet_session", sa.Text()))
    if "checkout_attempted" not in names:
        op.add_column("payment_checks", sa.Column("checkout_attempted", sa.Boolean(),
                                                  nullable=False, server_default=sa.false()))
    if not sa.inspect(db).has_table("payment_controls"):
        op.create_table("payment_controls",
            sa.Column("scope", sa.String(40), primary_key=True),
            sa.Column("paused", sa.Boolean(), nullable=False, server_default=sa.false()),
            sa.Column("allowed", sa.JSON(), nullable=False),
            sa.Column("version", sa.Integer(), nullable=False))
    if not sa.inspect(db).has_table("payment_control_requests"):
        op.create_table("payment_control_requests",
            sa.Column("actor_id", sa.Integer(), primary_key=True),
            sa.Column("request_id", sa.String(36), primary_key=True),
            sa.Column("fingerprint", sa.String(64), nullable=False),
            sa.Column("version", sa.Integer(), nullable=False))


def downgrade():
    # Preserve controls and replay protection on application rollback.
    pass
