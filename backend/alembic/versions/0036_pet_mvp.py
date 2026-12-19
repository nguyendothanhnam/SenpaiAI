"""Extend the prototype pet table and add the companion event journal."""

import sqlalchemy as sa
from alembic import op

revision = "0036"
down_revision = "0035"
branch_labels = None
depends_on = None


def upgrade():
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    existing = {column["name"] for column in inspector.get_columns("user_pets")}
    for column in (
        sa.Column("name", sa.String(24)),
        sa.Column("level", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("satiety_value", sa.Numeric(9, 6)),
        sa.Column("happiness", sa.Numeric(9, 6), nullable=False, server_default="65"),
        sa.Column("adopted_at", sa.DateTime(timezone=True)),
        sa.Column("state_updated_at", sa.DateTime(timezone=True)),
        sa.Column("last_interaction_at", sa.DateTime(timezone=True)),
    ):
        if column.name not in existing:
            op.add_column("user_pets", column)

    pet = sa.table(
        "user_pets", sa.column("exp"), sa.column("level"), sa.column("satiety"),
        sa.column("satiety_value"), sa.column("enabled_since"), sa.column("adopted_at"),
        sa.column("state_updated_at"), sa.column("last_interaction_at"),
    )
    # Preserve prototype EXP and the recorded care snapshot while adopting the new clock.
    level = sa.case(
        *((pet.c.exp >= 30 * (value - 1) + 10 * (value - 1) ** 2, value) for value in range(30, 1, -1)),
        else_=1,
    )
    bind.execute(pet.update().where(pet.c.satiety_value.is_(None)).values(
        level=level,
        satiety_value=sa.case((pet.c.satiety < 20, 20), (pet.c.satiety > 100, 100), else_=pet.c.satiety),
    ))
    bind.execute(pet.update().where(pet.c.adopted_at.is_(None)).values(
        adopted_at=sa.func.coalesce(pet.c.enabled_since, sa.func.now()),
    ))
    bind.execute(pet.update().where(pet.c.state_updated_at.is_(None)).values(state_updated_at=sa.func.now()))
    bind.execute(pet.update().where(pet.c.last_interaction_at.is_(None)).values(
        last_interaction_at=pet.c.state_updated_at,
    ))

    if not inspector.has_table("pet_events"):
        op.create_table(
            "pet_events",
            sa.Column("id", sa.Integer(), primary_key=True),
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("user_pets.user_id", ondelete="CASCADE"), nullable=False),
            sa.Column("source", sa.String(16), nullable=False),
            sa.Column("source_id", sa.String(64), nullable=False),
            sa.Column("app_day", sa.Date(), nullable=False),
            sa.Column("base_exp", sa.Integer(), nullable=False),
            sa.Column("bonus_exp", sa.Integer(), nullable=False),
            sa.Column("eligible_base_exp", sa.Integer(), nullable=False),
            sa.Column("gold_delta", sa.Integer(), nullable=False),
            sa.Column("idempotency_key", sa.String(128), nullable=False),
            sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
            sa.UniqueConstraint("idempotency_key", name="uq_pet_events_idempotency_key"),
            sa.CheckConstraint(
                "base_exp >= 0 AND bonus_exp >= 0 AND eligible_base_exp BETWEEN 0 AND base_exp AND gold_delta <= 0",
                name="ck_pet_events_amounts",
            ),
        )
    if "ix_pet_events_user_day" not in {index["name"] for index in sa.inspect(bind).get_indexes("pet_events")}:
        op.create_index("ix_pet_events_user_day", "pet_events", ["user_id", "app_day"])


def downgrade():
    raise RuntimeError("Archive companion progress and events before removing their schema.")
