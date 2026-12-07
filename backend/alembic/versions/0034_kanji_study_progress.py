"""Persist explicit Kanji study reviews; additive and repeat-safe."""
from alembic import op
import sqlalchemy as sa

revision='0034'
down_revision='0033'
branch_labels=depends_on=None


def upgrade():
    if 'user_kanji_study_progress' not in sa.inspect(op.get_bind()).get_table_names():
        op.create_table('user_kanji_study_progress',
            sa.Column('user_id',sa.Integer(),sa.ForeignKey('users.id',ondelete='CASCADE'),primary_key=True),
            sa.Column('character',sa.String(1),primary_key=True),
            sa.Column('level',sa.String(2),nullable=False),
            sa.Column('method',sa.String(12),nullable=False),
            sa.Column('reviewed_at',sa.DateTime(timezone=True),nullable=False,server_default=sa.func.now()))


def downgrade():
    raise RuntimeError('Archive Kanji study progress before removing its schema.')
