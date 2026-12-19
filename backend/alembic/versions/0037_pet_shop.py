"""Add the companion inventory and receipt-bound buffs."""

import sqlalchemy as sa
from alembic import op

revision = "0037"
down_revision = "0036"
branch_labels = None
depends_on = None


def upgrade():
    inspector = sa.inspect(op.get_bind())
    existing = {column["name"] for column in inspector.get_columns("user_pets")}
    if "food_exp_day" not in existing:
        op.add_column("user_pets", sa.Column("food_exp_day", sa.Date()))
    if "food_exp_bonus" not in existing:
        op.add_column("user_pets", sa.Column("food_exp_bonus", sa.Integer(), nullable=False, server_default="0"))
    if "pet_context" not in {column["name"] for column in inspector.get_columns("minigame_reward_rounds")}:
        op.add_column("minigame_reward_rounds", sa.Column("pet_context", sa.JSON()))

    if not inspector.has_table("pet_inventory"):
        op.create_table(
            "pet_inventory",
            sa.Column("user_id", sa.Integer(), sa.ForeignKey("user_pets.user_id", ondelete="CASCADE"), primary_key=True),
            sa.Column("item_id", sa.String(40), primary_key=True),
            sa.Column("quantity", sa.Integer(), nullable=False),
            sa.CheckConstraint("quantity >= 0", name="ck_pet_inventory_quantity"),
        )
    if not inspector.has_table("pet_equipment"):
        op.create_table(
            "pet_equipment",
            sa.Column("user_id", sa.Integer(), primary_key=True),
            sa.Column("slot", sa.String(8), primary_key=True),
            sa.Column("item_id", sa.String(40), nullable=False),
            sa.ForeignKeyConstraint(
                ["user_id", "item_id"], ["pet_inventory.user_id", "pet_inventory.item_id"],
                name="fk_pet_equipment_owned_item", ondelete="CASCADE",
            ),
            sa.CheckConstraint("slot IN ('hat', 'shirt', 'glasses', 'charm', 'timer')", name="ck_pet_equipment_slot"),
        )


def downgrade():
    raise RuntimeError("Archive companion inventory and receipt metadata before removing their schema.")
