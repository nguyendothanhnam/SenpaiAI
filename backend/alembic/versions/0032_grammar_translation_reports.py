"""Private grammar translation reports; additive and repeat-safe."""
from alembic import op
import sqlalchemy as sa
revision='0032'
down_revision='0031'
branch_labels=depends_on=None
def upgrade():
    if 'grammar_translation_reports' not in sa.inspect(op.get_bind()).get_table_names():
        op.create_table('grammar_translation_reports',sa.Column('id',sa.Integer(),primary_key=True),
            sa.Column('user_id',sa.Integer(),sa.ForeignKey('users.id',ondelete='CASCADE'),nullable=False),
            sa.Column('text',sa.Text(),nullable=False),sa.Column('translation',sa.Text(),nullable=False),
            sa.Column('comment',sa.String(1000),nullable=False,server_default=''),
            sa.Column('created_at',sa.DateTime(timezone=True),server_default=sa.func.now(),nullable=False))
    if 'ix_grammar_translation_reports_user_id' not in {v['name']for v in sa.inspect(op.get_bind()).get_indexes('grammar_translation_reports')}:
        op.create_index('ix_grammar_translation_reports_user_id','grammar_translation_reports',['user_id'])
def downgrade():raise RuntimeError('Archive private reports before removing their schema.')
