"""Versioned AI package policy, assignments, and overrides."""

from datetime import datetime, timezone

from alembic import op
import sqlalchemy as sa

revision = "0046"
down_revision = "0045"
branch_labels = None
depends_on = None


def time_column(name, *, required=False):
    return sa.Column(name, sa.DateTime(timezone=True), nullable=not required)


def user_reference(name, ondelete="SET NULL", *, primary=False, required=False):
    return sa.Column(name, sa.Integer(), sa.ForeignKey("users.id", ondelete=ondelete),
                     primary_key=primary, nullable=not (primary or required))


def immutable_config(bind):
    if bind.dialect.name == "postgresql":
        op.execute("""
            CREATE OR REPLACE FUNCTION ai_package_guard_config() RETURNS trigger AS $body$
            BEGIN
                IF OLD.activated_at IS NOT NULL AND
                    (OLD.configuration::jsonb IS DISTINCT FROM NEW.configuration::jsonb OR
                     OLD.notes IS DISTINCT FROM NEW.notes OR OLD.number IS DISTINCT FROM NEW.number OR
                     OLD.package_code IS DISTINCT FROM NEW.package_code OR
                     OLD.activated_at IS DISTINCT FROM NEW.activated_at) THEN
                    RAISE EXCEPTION 'activated_ai_version_is_immutable';
                END IF;
                RETURN NEW;
            END;
            $body$ LANGUAGE plpgsql;
        """)
        present = bind.execute(sa.text(
            "SELECT 1 FROM pg_trigger WHERE tgrelid = 'ai_package_versions'::regclass "
            "AND tgname = 'ai_package_immutable_config'"
        )).scalar()
        if present is None:
            op.execute("""CREATE TRIGGER ai_package_immutable_config BEFORE UPDATE ON ai_package_versions
                          FOR EACH ROW EXECUTE FUNCTION ai_package_guard_config()""")
    elif bind.dialect.name == "sqlite":
        op.execute("""
            CREATE TRIGGER IF NOT EXISTS ai_package_immutable_config BEFORE UPDATE ON ai_package_versions
            WHEN OLD.activated_at IS NOT NULL AND
                 (OLD.configuration IS NOT NEW.configuration OR OLD.notes IS NOT NEW.notes
                  OR OLD.number IS NOT NEW.number OR OLD.package_code IS NOT NEW.package_code
                  OR OLD.activated_at IS NOT NEW.activated_at)
            BEGIN SELECT RAISE(ABORT, 'activated_ai_version_is_immutable'); END;
        """)


def upgrade():
    bind = op.get_bind()
    if not sa.inspect(bind).has_table("ai_packages"):
        op.create_table("ai_packages", sa.Column("code", sa.String(32), primary_key=True),
                        sa.Column("name", sa.String(100), nullable=False),
                        sa.Column("description", sa.String(1000), nullable=False),
                        sa.Column("enabled", sa.Boolean(), nullable=False))
    if not sa.inspect(bind).has_table("ai_package_versions"):
        op.create_table(
            "ai_package_versions",
            sa.Column("package_code", sa.String(32), sa.ForeignKey("ai_packages.code"), primary_key=True),
            sa.Column("number", sa.Integer(), primary_key=True), sa.Column("state", sa.String(12), nullable=False),
            sa.Column("configuration", sa.JSON(), nullable=False), sa.Column("notes", sa.String(1000), nullable=False),
            time_column("created_at", required=True), user_reference("created_by"),
            time_column("effective_at"), time_column("activated_at"), time_column("withdrawn_at"),
            sa.CheckConstraint("state IN ('draft', 'active', 'retired')", name="ck_ai_package_version_state"),
        )
    if not sa.inspect(bind).has_table("ai_package_default"):
        op.create_table("ai_package_default", sa.Column("id", sa.Integer(), primary_key=True),
                        sa.Column("package_code", sa.String(32), sa.ForeignKey("ai_packages.code"), nullable=False),
                        sa.CheckConstraint("id = 1", name="ck_ai_package_default_singleton"))
    if not sa.inspect(bind).has_table("ai_package_assignments"):
        op.create_table(
            "ai_package_assignments", sa.Column("id", sa.Integer(), primary_key=True),
            user_reference("user_id", "CASCADE", required=True),
            sa.Column("package_code", sa.String(32), sa.ForeignKey("ai_packages.code"), nullable=False),
            sa.Column("pinned_version", sa.Integer()), time_column("starts_at", required=True), time_column("ends_at"),
            user_reference("assigned_by"), sa.Column("reason", sa.String(500), nullable=False),
            sa.ForeignKeyConstraint(["package_code", "pinned_version"],
                                    ["ai_package_versions.package_code", "ai_package_versions.number"]),
            sa.CheckConstraint("ends_at IS NULL OR ends_at > starts_at", name="ck_ai_package_assignment_dates"),
        )
    if not sa.inspect(bind).has_table("ai_package_limit_overrides"):
        op.create_table(
            "ai_package_limit_overrides", user_reference("user_id", "CASCADE", primary=True),
            sa.Column("kind", sa.String(32), primary_key=True), sa.Column("value", sa.BigInteger(), nullable=False),
            time_column("expires_at"), sa.Column("reason", sa.String(500), nullable=False),
            user_reference("created_by"), time_column("created_at", required=True),
            sa.CheckConstraint("value > 0", name="ck_ai_package_override_positive"),
        )
    for table, name, fields, partial in (
        ("ai_package_versions", "uq_ai_package_active", ["package_code"], True),
        ("ai_package_versions", "ix_ai_package_due", ["state", "effective_at"], False),
        ("ai_package_assignments", "ix_ai_package_assignment_user_start", ["user_id", "starts_at"], False),
    ):
        if name not in {item["name"] for item in sa.inspect(bind).get_indexes(table)}:
            options = {"postgresql_where": sa.text("state = 'active'"),
                       "sqlite_where": sa.text("state = 'active'")} if partial else {}
            op.create_index(name, table, fields, unique=partial, **options)
    immutable_config(bind)
    seed_default(bind)


def seed_default(bind):
    metadata = sa.MetaData()
    packages = sa.Table("ai_packages", metadata, autoload_with=bind)
    versions = sa.Table("ai_package_versions", metadata, autoload_with=bind)
    default = sa.Table("ai_package_default", metadata, autoload_with=bind)
    if bind.scalar(sa.select(default.c.id).where(default.c.id == 1)) is not None:
        return
    if bind.scalar(sa.select(packages.c.code).where(packages.c.code == "default")) is None:
        bind.execute(packages.insert().values(code="default", name="Default", description="", enabled=True))
    if bind.scalar(sa.select(versions.c.number).where(versions.c.package_code == "default",
                                                     versions.c.state == "active")) is None:
        last = bind.scalar(sa.select(sa.func.max(versions.c.number)).where(versions.c.package_code == "default"))
        now = datetime.now(timezone.utc)
        bind.execute(versions.insert().values(
            package_code="default", number=(last or 0) + 1, state="active", notes="", created_at=now,
            effective_at=now, activated_at=now, configuration={
                "models_by_feature": {}, "max_tokens_per_request": None, "max_context_length": None,
                "daily_tokens": None, "monthly_tokens": None, "requests_per_minute": None,
                "allowed_features": ["analysis_grammar", "analysis_translate", "analysis_jlpt_level", "chat",
                                     "dictionary", "grammar_practice", "internship", "library", "listening",
                                     "shiritori", "voice", "speech_transcription"],
                "on_quota_exhausted": "fallback", "on_request_too_large": "reject",
            },
        ))
    bind.execute(default.insert().values(id=1, package_code="default"))


def downgrade():
    raise RuntimeError("Archive package versions, assignments, and limits before removing revision 0046.")
