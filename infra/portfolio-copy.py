"""One-off protected Render transfer. Never overwrite a populated database."""
import os
import subprocess
import tempfile
from pathlib import Path

import psycopg
from psycopg import sql
from psycopg.conninfo import conninfo_to_dict


def fingerprint(db):
    db.execute("SET TIME ZONE 'UTC'")
    tables = db.execute("SELECT tablename FROM pg_tables WHERE schemaname='public' ORDER BY 1").fetchall()
    records = {}
    for (table,) in tables:
        stmt = sql.SQL("SELECT count(*), md5(string_agg(digest, '' ORDER BY digest)) FROM "
                       "(SELECT md5(to_jsonb(t)::text) digest FROM public.{} t) fingerprints").format(sql.Identifier(table))
        records[table] = db.execute(stmt).fetchone()
    sequences = db.execute("SELECT sequencename,last_value FROM pg_sequences WHERE schemaname='public' ORDER BY 1").fetchall()
    return records, sequences


def command(tool, dsn, *args):
    settings = conninfo_to_dict(dsn)
    env = {"LD_LIBRARY_PATH": "/tools", "PGCONNECT_TIMEOUT": "15", "PATH": "/tools:/usr/bin:/bin"}
    env.update({"PG" + k.upper(): v for k, v in settings.items() if k != "dbname"})
    proc = subprocess.run(["/tools/" + tool, "--no-password", "--dbname", settings["dbname"], *args],
                          env=env, capture_output=True, timeout=120)
    if proc.returncode:
        for marker in (b"could not connect", b"permission denied", b"already exists", b"version mismatch", b"error while loading shared libraries", b"unrecognized configuration parameter", b"could not execute query", b"missing", b"no matching tables"):
            if marker in proc.stderr.lower():
                print(tool, marker.decode())
        raise RuntimeError(tool + " did not complete")
    print(tool, "completed")


def transfer():
    source = os.environ["DATABASE_URL"]
    target = os.environ["OPSBRIDGE_NEON_URL"]
    with psycopg.connect(source, connect_timeout=10, autocommit=True) as src, psycopg.connect(
        target, connect_timeout=15, autocommit=True
    ) as dst:
        if not dst.pgconn.ssl_in_use or conninfo_to_dict(target).get("sslmode") != "verify-full" or not dst.info.host.endswith(".neon.tech") or src.info.host == dst.info.host:
            raise RuntimeError("Unexpected transfer endpoints")
        print("Target TLS connected, PostgreSQL", dst.info.server_version)
        expected = fingerprint(src)
        if not {"onboarding_onboardingcase", "consumed_domain_events", "portfolio_uploads"}.issubset(expected[0]):
            raise RuntimeError("Source tables missing")
        if os.getenv("DB_COPY") != "true":
            print("Preflight only", len(expected[0]), "tables")
            return
        if os.getenv("DB_MAINTENANCE") != "true":
            raise RuntimeError("Pause writes before transfer")
        if not fingerprint(dst)[0]:
            dst.execute("CREATE EXTENSION IF NOT EXISTS vector")
            with tempfile.TemporaryDirectory() as folder:
                path = str(Path(folder) / "portfolio.dump")
                command("pg_dump", source, "--format=custom", "--table=public.*", "--no-acl", "--file", path)
                command("pg_restore", target, "--single-transaction", "--no-owner", "--no-acl", path)
        if expected != fingerprint(dst) or expected != fingerprint(src):
            raise RuntimeError("Source and target differ")
        print("Matched all rows and sequences", len(expected[0]), "tables", sum(v[0] for v in expected[0].values()), "rows")


if __name__ == "__main__" and os.getenv("OPSBRIDGE_NEON_URL"):
    try:
        transfer()
    except Exception as exc:
        print("Transfer stopped at", type(exc).__name__, getattr(exc, "sqlstate", None), str(exc) if type(exc) is RuntimeError else "")
        raise SystemExit(1) from None
