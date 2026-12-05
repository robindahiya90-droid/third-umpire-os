#!/usr/bin/env bash
# Builds a fresh database from migrations + seed and runs the SQL tests.
set -euo pipefail
DB=${TEST_DB:-tu_test}
PSQL=${PSQL:-"sudo -u postgres psql"}
cd "$(dirname "$0")/../.."
$PSQL -q -c "drop database if exists $DB" -c "create database $DB" >/dev/null
for f in tests/db/00_supabase_stub.sql supabase/migrations/*.sql supabase/seed.sql; do
  $PSQL -q -v ON_ERROR_STOP=1 -d $DB -f "$f" >/dev/null
done
for f in tests/db/[1-9]*_test.sql; do
  echo "== $f"
  $PSQL -v ON_ERROR_STOP=1 -d $DB -f "$f"
done
