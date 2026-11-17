#!/bin/sh
# The integration suite: the app's own client code (src/lib/social/api.ts, the
# backup engine, the profile calls) against the real SQL, through a real
# PostgREST, as the `authenticated` role with a per-user JWT. All local:
#
#   npm run test:integration            # everything
#   npm run test:integration -- friends # one file, any jest arguments
#
# It makes its own Postgres (with-postgres.sh: a temp cluster on a free port),
# applies the stubs and then every migration in order, once each, as the owner
# ran them, starts PostgREST on another free port with a secret made here, runs
# Jest (jest.integration.config.js), and stops and deletes all of it on the way
# out. It never reads .env.local and never talks to the hosted project.
#
# Without Postgres or PostgREST installed it says so and passes (skipped), so it
# can sit in a script that runs everywhere. HUDHUD_INTEGRATION_REQUIRED=1 makes
# that a failure instead.
set -eu
HERE=$(cd "$(dirname "$0")" && pwd)
ROOT=$(cd "$HERE/../.." && pwd)

skip() {
  echo "integration tests SKIPPED: $1"
  echo "  Install: brew install postgresql@16 postgrest"
  [ "${HUDHUD_INTEGRATION_REQUIRED:-0}" = 1 ] && exit 1
  exit 0
}

find_bin() {
  if command -v "$1" >/dev/null 2>&1; then command -v "$1"; return 0; fi
  for dir in /opt/homebrew/bin /usr/local/bin /opt/homebrew/opt/postgresql@*/bin /usr/local/opt/postgresql@*/bin /usr/lib/postgresql/*/bin; do
    if [ -x "$dir/$1" ]; then echo "$dir/$1"; return 0; fi
  done
  return 1
}

if [ -z "${HUDHUD_PG_WORK:-}" ]; then
  find_bin initdb >/dev/null || skip "Postgres is not installed (no initdb)."
  find_bin postgrest >/dev/null || skip "PostgREST is not installed."
  exec "$HERE/with-postgres.sh" "$0" "$@"
fi

# From here: inside with-postgres.sh, with PGHOST / PGPORT / PGUSER set to the throwaway cluster.
POSTGREST=$(find_bin postgrest)
DB=hudhud_integration
WORK="$HUDHUD_PG_WORK"
cd "$ROOT"

psql -q -d postgres -c "create database $DB" >/dev/null
apply() {
  psql -q -d "$DB" -v ON_ERROR_STOP=1 -f "$1" >"$WORK/apply.log" 2>&1 || { echo "integration: $1 failed:" >&2; cat "$WORK/apply.log" >&2; exit 1; }
}
# What a Supabase project has before any of our SQL: the auth schema and roles, and Storage's tables.
apply supabase/tests/auth_stub.sql
apply supabase/tests/storage_stub.sql
# Every migration, in order, once.
for file in $(ls supabase/migrations/*.sql | sort); do apply "$file"; done
# PostgREST logs in as authenticator; it must be able to connect to this database.
psql -q -d "$DB" -c "grant connect on database $DB to authenticator" >/dev/null

SECRET=$(node -e "console.log(require('crypto').randomBytes(32).toString('hex'))")
API_PORT=$(node -e "const s=require('net').createServer().listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})")

PGRST_DB_URI="postgres://authenticator@127.0.0.1:$PGPORT/$DB" \
PGRST_DB_SCHEMAS=public \
PGRST_DB_ANON_ROLE=anon \
PGRST_DB_POOL=10 \
PGRST_DB_MAX_ROWS=1000 \
PGRST_JWT_SECRET="$SECRET" \
PGRST_SERVER_HOST=127.0.0.1 \
PGRST_SERVER_PORT="$API_PORT" \
PGRST_LOG_LEVEL=error \
  "$POSTGREST" >"$WORK/postgrest.log" 2>&1 &
API_PID=$!
trap 'kill $API_PID 2>/dev/null || true' EXIT INT TERM

ready=0
for _ in $(seq 1 100); do
  if node -e "fetch('http://127.0.0.1:$API_PORT/').then(r=>process.exit(r.status<500?0:1),()=>process.exit(1))" 2>/dev/null; then ready=1; break; fi
  kill -0 $API_PID 2>/dev/null || break
  sleep 0.1
done
if [ "$ready" != 1 ]; then echo "integration: PostgREST did not start:" >&2; cat "$WORK/postgrest.log" >&2; exit 1; fi

status=0
HUDHUD_IT_API="http://127.0.0.1:$API_PORT" \
HUDHUD_IT_JWT_SECRET="$SECRET" \
HUDHUD_IT_DB="$DB" \
TZ="${HUDHUD_IT_TZ:-America/New_York}" \
  node_modules/.bin/jest --config jest.integration.config.js --runInBand "$@" || status=$?

if [ -f "$WORK/assertions.count" ]; then
  echo "Assertions: $(awk '{ n += $1 } END { print n }' "$WORK/assertions.count") (every expect that ran)"
fi
if [ $status != 0 ] && [ -s "$WORK/postgrest.log" ]; then
  echo "--- PostgREST log (last lines) ---" >&2
  tail -20 "$WORK/postgrest.log" >&2
fi
exit $status
