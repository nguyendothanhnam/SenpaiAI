"""Account lifecycle. Keep pre-existing activation flags and sessions intact."""
from alembic import op
import sqlalchemy as sa

revision = "0052"
down_revision = "0051"
branch_labels = depends_on = None

FIELDS = {
    "locked_at": sa.DateTime(timezone=True),
    "locked_by": sa.Integer,
    "lock_reason": sa.String(500),
    "lock_public": sa.Boolean,
    "locked_until": sa.DateTime(timezone=True),
    "last_login_at": sa.DateTime(timezone=True),
    "temporary_until": sa.DateTime(timezone=True),
    "sessions_revoked_at": sa.DateTime(timezone=True),
    "deleted_at": sa.DateTime(timezone=True),
    "deleted_email_digest": sa.String(64),
}


def upgrade():
    existing = {c["name"] for c in sa.inspect(op.get_bind()).get_columns("users")}
    for name, kind in FIELDS.items():
        if name not in existing:
            op.add_column("users", sa.Column(name, kind, nullable=True))


def downgrade():
    # Discarding this metadata would allow reuse of temporary credentials.
    raise RuntimeError("account_lifecycle_requires_explicit_rollback")
