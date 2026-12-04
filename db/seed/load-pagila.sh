#!/usr/bin/env bash
# Loads the transformed Pagila as labs_migrator, then runs the checks.
# Usage: MIGRATOR_DATABASE_URL=postgresql://labs_migrator:...@host/neondb?sslmode=require db/seed/load-pagila.sh
# The same script loads Neon and the local Docker database. If psql is not
# installed, it runs psql from the pgvector/pgvector:pg18 image.
set -euo pipefail
: "${MIGRATOR_DATABASE_URL:?set MIGRATOR_DATABASE_URL (never print it)}"
DIR="$(cd "$(dirname "$0")" && pwd)"
CACHE="$DIR/.cache"
[ -s "$CACHE/schema.pagila.sql" ] || "$DIR/fetch-pagila.sh"

run_psql() {
  if command -v psql >/dev/null; then
    psql "$MIGRATOR_DATABASE_URL" -v ON_ERROR_STOP=1 -q "$@"
  else
    docker run --rm -i pgvector/pgvector:pg18 psql "$MIGRATOR_DATABASE_URL" -v ON_ERROR_STOP=1 -q "$@"
  fi
}
q() { run_psql -tA -c "$1"; }

echo "Loading schema..."; run_psql < "$CACHE/schema.pagila.sql" > /dev/null
echo "Loading data...";   run_psql < "$CACHE/data.pagila.sql" > /dev/null
run_psql -c "drop table pagila.film_embedding;"
run_psql -c "refresh materialized view pagila.rental_by_category;"
run_psql -c "revoke execute on all functions in schema pagila from public;"

fail=0
check() { # name, sql, expected
  got="$(q "$2")"
  if [ "$got" = "$3" ]; then echo "ok   $1 = $got"; else echo "FAIL $1: expected '$3', got '$got'"; fail=1; fi
}
check "film rows"           "select count(*) from pagila.film" "1000"
check "tables in public"    "select count(*) from pg_tables where schemaname = 'public'" "0"
check "rental date range"   "select min(rental_date)::date || ' to ' || max(rental_date)::date from pagila.rental" "2022-02-14 to 2026-07-28"
check "roles clean"         "select count(*) from pg_roles where rolname in ('labs_migrator','demo_readonly','support_app','labs_ledger') and (rolsuper or rolbypassrls or pg_has_role(rolname,'neon_superuser','member') or pg_has_role(rolname,'pg_read_all_data','member'))" "0"
check "schema privileges"   "select has_schema_privilege('demo_readonly','support','usage') or has_schema_privilege('demo_readonly','labs_shared','usage') or has_schema_privilege('demo_readonly','public','usage') or has_schema_privilege('labs_ledger','support','usage') or has_schema_privilege('demo_readonly','pagila','create')" "f"
check "public can run pagila functions" "select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'pagila' and has_function_privilege('demo_readonly', p.oid, 'execute')" "0"
echo "Database size: $(q "select pg_size_pretty(pg_database_size(current_database()))") (budget: Pagila under 100 MB)"
exit $fail
