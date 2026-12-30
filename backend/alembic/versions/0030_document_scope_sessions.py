"""Explicit document scope and rotating login sessions (additive, repeatable)."""
from alembic import op
import sqlalchemy as sa

revision = '0030'
down_revision = '0029'
branch_labels = depends_on = None


def upgrade():
    bind = op.get_bind()
    inspector = sa.inspect(bind)
    if 'scope' not in {c['name'] for c in inspector.get_columns('documents')}:
        op.add_column('documents', sa.Column('scope', sa.String(12), nullable=True))
    # Only classify unclassified rows. Never promote an existing personal row.
    op.execute("UPDATE documents SET scope = CASE WHEN user_id IS NULL THEN 'system' ELSE 'personal' END WHERE scope IS NULL")
    if bind.dialect.name == 'sqlite':
        # Avoid rebuilding a referenced table: SQLite batch recreation could delete
        # downstream lesson/question references. This trigger precedes SET NULL.
        op.execute("""CREATE TRIGGER IF NOT EXISTS documents_owner_delete BEFORE DELETE ON users
          BEGIN DELETE FROM documents WHERE user_id = OLD.id AND scope = 'personal'; END""")
        for action in ('INSERT', 'UPDATE'):
            op.execute(f"""CREATE TRIGGER IF NOT EXISTS documents_scope_{action.lower()} BEFORE {action} ON documents
              WHEN NEW.scope IS NULL OR NOT ((NEW.scope = 'system' AND NEW.user_id IS NULL) OR
              (NEW.scope = 'personal' AND NEW.user_id IS NOT NULL))
              BEGIN SELECT RAISE(ABORT, 'invalid document scope/owner'); END""")
    else:
        op.alter_column('documents', 'scope', nullable=False, server_default='system')
        for fk in sa.inspect(bind).get_foreign_keys('documents'):
            if fk['constrained_columns'] == ['user_id'] and fk.get('options', {}).get('ondelete', '').upper() != 'CASCADE':
                op.drop_constraint(fk['name'], 'documents', type_='foreignkey')
        if not any(fk['constrained_columns'] == ['user_id'] for fk in sa.inspect(bind).get_foreign_keys('documents')):
            op.create_foreign_key('fk_documents_owner', 'documents', 'users', ['user_id'], ['id'], ondelete='CASCADE')
        if 'ck_documents_scope_owner' not in {c['name'] for c in sa.inspect(bind).get_check_constraints('documents')}:
            op.create_check_constraint('ck_documents_scope_owner', 'documents', "(scope = 'system' AND user_id IS NULL) OR (scope = 'personal' AND user_id IS NOT NULL)")
    if 'ix_documents_scope' not in {i['name'] for i in sa.inspect(bind).get_indexes('documents')}:
        op.create_index('ix_documents_scope', 'documents', ['scope'])
    if 'auth_sessions' not in sa.inspect(bind).get_table_names():
        op.create_table('auth_sessions',
            sa.Column('id', sa.String(64), primary_key=True),
            sa.Column('user_id', sa.Integer(), sa.ForeignKey('users.id', ondelete='CASCADE'), nullable=False, index=True),
            sa.Column('refresh_hash', sa.String(64), nullable=False),
            sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
            sa.Column('revoked', sa.Boolean(), nullable=False, server_default=sa.false()))


def downgrade():
    raise RuntimeError('Scope/session downgrade requires an explicit archival plan; no data removed.')
