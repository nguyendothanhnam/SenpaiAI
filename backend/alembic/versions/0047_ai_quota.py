"""Atomic quota admission and reconciliation ledger."""

from datetime import datetime
import uuid
from zoneinfo import ZoneInfo

import sqlalchemy as sa
from alembic import op

from app.core.config import settings

revision = "0047"
down_revision = "0046"
branch_labels = None
depends_on = None
EPOCH = uuid.UUID("fec66327-055c-4963-9b3d-467e8137262c")


def upgrade():
    bind = op.get_bind()
    if not sa.inspect(bind).has_table("ai_quota_entries"):
        op.create_table(
            "ai_quota_entries", sa.Column("id", sa.Uuid(), primary_key=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("users.id", ondelete="CASCADE")),
            sa.Column("day", sa.Date(), nullable=False), sa.Column("started_at", sa.DateTime(timezone=True)),
            sa.Column("feature", sa.String(64), nullable=False), sa.Column("kind", sa.String(16), nullable=False),
            sa.Column("reserved_tokens", sa.BigInteger(), nullable=False),
            sa.Column("charged_tokens", sa.BigInteger(), nullable=False),
            sa.Column("settled", sa.Boolean(), nullable=False), sa.Column("violation", sa.String(40)),
        )
    for name, fields in (
        ("ix_ai_quota_user_day", ["user_id", "day"]),
        ("ix_ai_quota_user_start", ["user_id", "kind", "started_at"]),
        ("ix_ai_quota_cleanup", ["day"]),
    ):
        if name not in {item["name"] for item in sa.inspect(bind).get_indexes("ai_quota_entries")}:
            op.create_index(name, "ai_quota_entries", fields)
    metadata = sa.MetaData()
    entries = sa.Table("ai_quota_entries", metadata, sa.Column("id", sa.Uuid(), primary_key=True),
                       autoload_with=bind)
    if bind.scalar(sa.select(entries.c.id).where(entries.c.id == EPOCH)) is not None:
        return
    daily = sa.Table("ai_usage_daily", metadata, autoload_with=bind)
    today = datetime.now(ZoneInfo(settings.app_timezone)).date()
    rows = bind.execute(sa.select(daily.c.user_id, daily.c.day,
                                  sa.func.sum(daily.c.input_tokens + daily.c.output_tokens))
                        .where(daily.c.day >= today.replace(day=1), daily.c.user_id.is_not(None))
                        .group_by(daily.c.user_id, daily.c.day))
    for user_id, day, charged in rows:
        bind.execute(entries.insert().values(id=uuid.uuid4(), user_id=user_id, day=day, feature="migration",
                                             kind="baseline", reserved_tokens=0, charged_tokens=charged, settled=True))
    bind.execute(entries.insert().values(id=EPOCH, day=today, feature="migration", kind="epoch",
                                         reserved_tokens=0, charged_tokens=0, settled=True))


def downgrade():
    raise RuntimeError("Archive quota accounting before removing revision 0047.")
