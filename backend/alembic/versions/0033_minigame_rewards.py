"""Server-issued minigame receipts; additive and repeat-safe."""
from alembic import op
import sqlalchemy as sa

revision = '0033'
down_revision = '0032'
branch_labels = depends_on = None


def upgrade():
    if 'minigame_reward_rounds' not in sa.inspect(op.get_bind()).get_table_names():
        op.create_table('minigame_reward_rounds',
            sa.Column('id', sa.String(36), primary_key=True),
            sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
            sa.Column('client_id', sa.String(180), nullable=False),
            sa.Column('game', sa.String(20), nullable=False),
            sa.Column('level', sa.String(2), nullable=False),
            sa.Column('started_at', sa.DateTime(timezone=True), nullable=False),
            sa.Column('finished_at', sa.DateTime(timezone=True), nullable=True),
            sa.Column('coins', sa.Integer(), nullable=False, server_default='0'),
            sa.Column('result', sa.JSON(), nullable=True),
            sa.UniqueConstraint('user_id', 'client_id', name='uq_minigame_reward_client'),
            sa.CheckConstraint('coins >= 0', name='ck_minigame_reward_coins'))
    if 'ix_minigame_reward_user_time' not in {v['name'] for v in sa.inspect(op.get_bind()).get_indexes('minigame_reward_rounds')}:
        op.create_index('ix_minigame_reward_user_time', 'minigame_reward_rounds', ['user_id', 'finished_at'])


def downgrade():
    raise RuntimeError('Archive reward receipts before removing their schema.')
