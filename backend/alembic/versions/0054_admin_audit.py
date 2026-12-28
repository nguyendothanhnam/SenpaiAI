"""Keep audit numbers independent of account deletion and reject in-place edits."""
from alembic import op
import sqlalchemy as sa

revision = "0054"
down_revision = "0053"
branch_labels = depends_on = None


def upgrade():
    from app.models.database import AdminAction, AdminOperationReceipt

    conn = op.get_bind()
    AdminAction.__table__.create(conn, checkfirst=True)
    AdminOperationReceipt.__table__.create(conn, checkfirst=True)
    foreign = [fk for fk in sa.inspect(conn).get_foreign_keys("admin_actions")
               if fk["constrained_columns"] in (["actor_id"], ["target_id"])]
    if foreign:
        convention = {"fk": "fk_%(table_name)s_%(column_0_name)s"}
        with op.batch_alter_table("admin_actions", naming_convention=convention) as batch:
            for fk in foreign:
                batch.drop_constraint(fk["name"] or "fk_admin_actions_" + fk["constrained_columns"][0],
                                      type_="foreignkey")
    if not any(index["name"] == "ix_admin_actions_time" for index in sa.inspect(conn).get_indexes("admin_actions")):
        op.create_index("ix_admin_actions_time", "admin_actions", ["created_at", "id"])
    if conn.dialect.name == "sqlite":
        op.execute("""CREATE TRIGGER IF NOT EXISTS admin_actions_no_update BEFORE UPDATE ON admin_actions
                      BEGIN SELECT RAISE(ABORT, 'immutable audit'); END""")
    elif conn.dialect.name == "postgresql":
        op.execute("""CREATE OR REPLACE FUNCTION prevent_audit_edit() RETURNS trigger LANGUAGE plpgsql AS $$
                      BEGIN RAISE EXCEPTION 'immutable audit'; END; $$""")
        op.execute("DROP TRIGGER IF EXISTS admin_actions_no_update ON admin_actions")
        op.execute("""CREATE TRIGGER admin_actions_no_update BEFORE UPDATE ON admin_actions
                      FOR EACH ROW EXECUTE FUNCTION prevent_audit_edit()""")


def downgrade():
    # A previous schema could rewrite rows during account deletion.
    raise RuntimeError("Cannot restore cascading audit references safely")
