#!/usr/bin/env bash
# Run the Phase 1 security migration and tests in a throwaway PostgreSQL
# container: Supabase stub -> legacy V2 schema -> migrations -> tests.
#
#   bash supabase/tests/local/run-local.sh             # migrated schema (must pass)
#   bash supabase/tests/local/run-local.sh --baseline  # also show legacy failures first
#
# Requires Docker. Touches no remote database.
set -euo pipefail
export MSYS_NO_PATHCONV=1 # keep container paths intact under Git Bash

SUPABASE_DIR="$(cd "$(dirname "$0")/../.." && pwd)"
HOST_DIR="$SUPABASE_DIR"
command -v cygpath >/dev/null 2>&1 && HOST_DIR="$(cygpath -w "$SUPABASE_DIR")"
NAME="instalease-security-test"
IMAGE="${POSTGRES_IMAGE:-postgres:17-alpine}"

cleanup() { docker rm -f "$NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT
cleanup

docker run -d --name "$NAME" -e POSTGRES_PASSWORD=postgres -v "$HOST_DIR:/sb:ro" "$IMAGE" >/dev/null
# The image restarts once after initialisation; wait for a stable server.
for _ in $(seq 1 60); do
  if docker exec "$NAME" psql -U postgres -qtAc 'SELECT 1' >/dev/null 2>&1; then
    sleep 2
    docker exec "$NAME" psql -U postgres -qtAc 'SELECT 1' >/dev/null 2>&1 && break
  fi
  sleep 1
done

run_sql() { docker exec -i "$NAME" psql -U postgres -v ON_ERROR_STOP=1 -q -f "$1"; }

echo "== Supabase stub and legacy V2 schema"
run_sql /sb/tests/local/00_supabase_stub.sql
run_sql /sb/legacy-sql/COMPLETE_SCHEMA_V2.sql >/dev/null
run_sql /sb/legacy-sql/SCHEMA_V2_ADDITIONS.sql >/dev/null

if [[ "${1:-}" == "--baseline" ]]; then
  echo "== Security tests BEFORE migrations (failures expected)"
  run_sql /sb/tests/phase1_security.test.sql || true
fi

echo "== Applying migrations"
for file in "$SUPABASE_DIR"/migrations/*.sql; do
  echo "   $(basename "$file")"
  run_sql "/sb/migrations/$(basename "$file")"
done

echo "== Security tests AFTER migrations"
run_sql /sb/tests/phase1_security.test.sql
