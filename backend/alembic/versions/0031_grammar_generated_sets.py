"""Owned generated practice sets and resumable session metadata."""
from alembic import op
import sqlalchemy as sa

revision = '0031'
down_revision = '0030'
branch_labels = depends_on = None


def upgrade():
    bind = op.get_bind()
    if 'daily_task_items' in sa.inspect(bind).get_table_names():
        checks = sa.inspect(bind).get_check_constraints('daily_task_items')
        if not any('listening' in c.get('sqltext','') for c in checks if c['name']=='ck_daily_task_items_type'):
            with op.batch_alter_table('daily_task_items') as batch:
                if any(c['name']=='ck_daily_task_items_type' for c in checks):
                    batch.drop_constraint('ck_daily_task_items_type',type_='check')
                batch.create_check_constraint('ck_daily_task_items_type',"item_type IN ('grammar', 'kanji', 'vocab', 'flashcard', 'listening')")
    if 'practice_metadata'  not in {c['name'] for c in sa.inspect(bind).get_columns('learning_sessions')}:
        op.add_column('learning_sessions', sa.Column('practice_metadata', sa.JSON(), nullable=True))
    if 'grammar_generated_sets' not in sa.inspect(bind).get_table_names():
        op.create_table('grammar_generated_sets',
            sa.Column('id', sa.Integer(), primary_key=True),
            sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False),
            sa.Column('title', sa.String(120), nullable=False),
            sa.Column('jlpt_level', sa.String(2), nullable=False),
            sa.Column('question_ids', sa.JSON(), nullable=False),
            sa.Column('question_types', sa.JSON(), nullable=False),
            sa.Column('report', sa.JSON(), nullable=False),
            sa.Column('last_session_id', sa.Integer(), sa.ForeignKey('learning_sessions.id', ondelete='SET NULL')),
            sa.Column('created_at', sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False))
    if 'ix_grammar_generated_sets_user_id' not in {i['name'] for i in sa.inspect(bind).get_indexes('grammar_generated_sets')}:
        op.create_index('ix_grammar_generated_sets_user_id', 'grammar_generated_sets', ['user_id'])


def downgrade():
    raise RuntimeError('Archive generated sets before a manual downgrade; no data removed.')
