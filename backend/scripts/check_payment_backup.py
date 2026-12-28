"""Exercise the checkout migration and logical restore using synthetic data only."""
import importlib.util
import os
from pathlib import Path
import secrets
import socket
import subprocess
from tempfile import TemporaryDirectory

import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations


def exercise(folder):
    # Explicit connection details for a private temporary cluster. Never use the app DSN.
    env = {k:v for k,v in os.environ.items() if not k.upper().startswith("PG")}
    password = secrets.token_urlsafe(36)
    pwfile = folder / "bootstrap"
    pwfile.write_text(password, encoding="ascii")
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
    host = "127.0.0.1"
    env.update(PGHOST=host, PGPORT=str(port), PGUSER="drill", PGPASSWORD=password, PGCONNECT_TIMEOUT="8")

    def run(*args):
        subprocess.run(args, env=env, check=True, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL)

    cluster = folder / "db"
    archive = folder / "sample.dump"
    run("initdb", "-D", cluster, "-U", "drill", "--auth=scram-sha-256", "--encoding=UTF8",
        "--locale=C", "--pwfile", pwfile)
    run("pg_ctl", "-D", cluster, "-l", folder / "run.log", "-o", f"-h {host} -p {port}", "-w", "start")
    try:
        run("createdb", "seed")
        run("createdb", "recovered")
        migration = next((Path(__file__).resolve().parents[1] / "alembic/versions").glob("*_payment_records.py"))
        spec = importlib.util.spec_from_file_location("financial_schema", migration)
        revision = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(revision)
        def database(name):
            url = sa.URL.create("postgresql+psycopg2", "drill", password, host, port, name)
            return sa.create_engine(url, poolclass=sa.pool.NullPool)

        with database("seed").begin() as db:
            db.execute(sa.text("CREATE TABLE ai_orders (code varchar(32) PRIMARY KEY, amount bigint NOT NULL)"))
            db.execute(sa.text("INSERT INTO ai_orders VALUES ('sample',49000),('legacy',99000)"))
            with Operations.context(MigrationContext.configure(db)):
                revision.upgrade()
                db.execute(sa.text("UPDATE order_records SET accepted_at=now(), publication='{}', "
                                   "language='vi', policy_version='sample-1' WHERE order_code='sample'"))
                revision.upgrade()
        run("pg_dump", "--format=custom", "--file", archive, "seed")
        run("pg_restore", "--exit-on-error", "--no-owner", "--no-privileges", "--dbname=recovered", archive)
        with database("recovered").connect() as db:
            records = db.execute(sa.text("""
                SELECT code, amount, receipt_number, policy_version, accepted_at IS NOT NULL
                FROM ai_orders JOIN order_records ON code=order_code ORDER BY code
            """)).all()
            if records != [("legacy",99000,"BN-legacy",None,False), ("sample",49000,"BN-sample","sample-1",True)]:
                raise RuntimeError("restored_records_differ")
            inspector = sa.inspect(db)
            if not inspector.get_foreign_keys("order_records") or not any(
                item["unique"] and item["column_names"] == ["receipt_number"]
                for item in inspector.get_indexes("order_records")
            ):
                raise RuntimeError("restored_constraints_missing")
            print("PostgreSQL dump and restore verified: revision", revision.revision,
                  "applied twice, two synthetic orders, consent, foreign key and unique receipt index.")
    finally:
        run("pg_ctl", "-D", cluster, "-m", "fast", "-w", "stop")


if __name__ == "__main__":
    with TemporaryDirectory(prefix="receipt-drill-", dir=Path.cwd()) as temp:
        exercise(Path(temp))
