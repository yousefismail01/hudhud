#!/bin/sh
# Runs a command against a throwaway Postgres of its own:
#
#   supabase/tests/with-postgres.sh supabase/tests/run.sh
#
# A new cluster in a temp directory, on a free port of 127.0.0.1 only, with
# PGHOST / PGPORT / PGUSER set for the command. Stopped and deleted when the
# command ends, however it ends. Never a system-wide Postgres, never the hosted
# project. Needs only a Postgres install (initdb, pg_ctl, psql) and node.
set -eu

find_bin() {
  if command -v "$1" >/dev/null 2>&1; then command -v "$1"; return 0; fi
  for dir in /opt/homebrew/bin /usr/local/bin /opt/homebrew/opt/postgresql@*/bin /usr/local/opt/postgresql@*/bin /usr/lib/postgresql/*/bin; do
    if [ -x "$dir/$1" ]; then echo "$dir/$1"; return 0; fi
  done
  return 1
}

INITDB=$(find_bin initdb) || { echo "with-postgres: no Postgres found (initdb). Install it: brew install postgresql@16" >&2; exit 127; }
PG_CTL=$(find_bin pg_ctl) || { echo "with-postgres: no Postgres found (pg_ctl)." >&2; exit 127; }
PSQL=$(find_bin psql) || { echo "with-postgres: no psql found." >&2; exit 127; }
command -v node >/dev/null 2>&1 || { echo "with-postgres: node is needed to pick a free port." >&2; exit 127; }
# The command (run.sh, psql in the tests) finds the same binaries.
PATH="$(dirname "$PSQL"):$PATH"
export PATH

WORK=$(mktemp -d "${TMPDIR:-/tmp}/hudhud-pg.XXXXXX")
PORT=$(node -e "const s=require('net').createServer().listen(0,'127.0.0.1',()=>{console.log(s.address().port);s.close()})")

cleanup() {
  status=$?
  trap - EXIT INT TERM
  "$PG_CTL" -D "$WORK/data" -m immediate -w stop >/dev/null 2>&1 || true
  rm -rf "$WORK"
  exit $status
}
trap cleanup EXIT INT TERM

"$INITDB" -D "$WORK/data" -U postgres --auth=trust -E UTF8 --locale=en_US.UTF-8 >"$WORK/initdb.log" 2>&1 || { cat "$WORK/initdb.log" >&2; exit 1; }
# TCP on this machine only; no socket file (a temp path can be too long for one). UTC, as on Supabase.
"$PG_CTL" -D "$WORK/data" -l "$WORK/postgres.log" -w \
  -o "-p $PORT -c listen_addresses=127.0.0.1 -c unix_socket_directories='' -c timezone=UTC -c fsync=off -c synchronous_commit=off -c full_page_writes=off -c max_connections=60" \
  start >/dev/null || { cat "$WORK/postgres.log" >&2; exit 1; }

export PGHOST=127.0.0.1 PGPORT="$PORT" PGUSER=postgres
unset PGDATABASE PGPASSWORD PGSERVICE 2>/dev/null || true
export HUDHUD_PG_WORK="$WORK"

"$@"
