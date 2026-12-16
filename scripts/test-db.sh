#!/usr/bin/env bash
# Builds a throwaway local database, applies every migration, then runs the SQL tests.
# Needs a local PostgreSQL 15+ you can reach with psql (e.g. `sudo -u postgres`).
set -euo pipefail
cd "$(dirname "$0")/.."
DB=rms_test
PSQL="${PSQL:-psql}"
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB"
$PSQL -q -v ON_ERROR_STOP=1 -d $DB -f supabase/tests/local_auth_stub.sql
for f in supabase/migrations/*.sql; do $PSQL -q -v ON_ERROR_STOP=1 -d $DB -f "$f"; done
for f in supabase/tests/*.test.sql; do echo "== $f"; $PSQL -q -v ON_ERROR_STOP=1 -d $DB -f "$f" >/dev/null; done
echo "All database tests passed."
