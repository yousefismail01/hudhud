#!/bin/sh
# Runs the SQL attack tests against a throwaway local Postgres (never the hosted
# project). Needs a running server; PGHOST/PGPORT/PGUSER as usual, e.g.
#   PGHOST=127.0.0.1 PGPORT=54329 PGUSER=postgres supabase/tests/run.sh
set -e
# Every step below filters its output and ends `|| true`, so a failed check or migration would not stop the run:
# the whole run's output is kept and the script fails if any line says FAIL or ERROR (audit 2026-12-02).
if [ -z "$HUDHUD_SQL_INNER" ]; then
  out=$(mktemp)
  HUDHUD_SQL_INNER=1 sh "$0" "$@" 2>&1 | tee "$out"
  if grep -qE 'FAIL|ERROR' "$out"; then
    echo "SQL tests: a check or migration failed (FAIL or ERROR above)." >&2
    rm -f "$out"
    exit 1
  fi
  rm -f "$out"
  exit 0
fi
cd "$(dirname "$0")/../.."
DB=hudhud_social_test
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null
psql -q -d $DB -v ON_ERROR_STOP=1 \
  -f supabase/tests/auth_stub.sql \
  -f supabase/migrations/20261116000000_profiles.sql \
  -f supabase/migrations/20261116120000_social.sql 2>&1 | grep -v NOTICE || true
# Run the social migration twice: it must be safe to run again.
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116120000_social.sql 2>&1 | grep -v NOTICE || true
# People who shared before "keep what is memorized private": their rows must mean what they meant.
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/tests/upgrade_before.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116140000_private_progress.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -t -A -f supabase/tests/upgrade_after.sql 2>&1 | grep -E 'passed|FAIL|ERROR' || true
# And again: it must be safe to run twice, and must not turn back on what was turned off since.
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116140000_private_progress.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -t -A -f supabase/tests/upgrade_again.sql 2>&1 | grep -E 'passed|FAIL|ERROR' || true
psql -q -d $DB -t -A -f supabase/tests/social_test.sql 2>&1 | grep -E 'passed|FAIL|\||ERROR' | grep -v '^$' || true
# The backup migration, twice as well, then its attacks.
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116150000_backup.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116150000_backup.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -t -A -f supabase/tests/backup_test.sql 2>&1 | grep -E 'passed|FAIL|\||ERROR' | grep -v '^$' || true
# Group khatm (and the banned-members list), twice as well, then its attacks.
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116160000_group_khatm.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116160000_group_khatm.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -t -A -f supabase/tests/group_khatm_test.sql 2>&1 | grep -E 'passed|FAIL|\||ERROR' | grep -v '^$' || true
# Profile photos: the storage stub, the migration twice, then its attacks.
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/tests/storage_stub.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116170000_profile_photos.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116170000_profile_photos.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -t -A -f supabase/tests/photo_test.sql 2>&1 | grep -E 'passed|FAIL|\||ERROR' | grep -v '^$' || true
# The language filter, twice, then what it must catch and leave alone.
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116180000_language_filter.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116180000_language_filter.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -t -A -f supabase/tests/language_filter_test.sql 2>&1 | grep -E 'passed|FAIL|\||ERROR' | grep -v '^$' || true
# Public groups and announcements, twice each, then their attacks.
for f in 20261116190000_public_groups 20261116200000_announcements 20261116190000_public_groups 20261116200000_announcements; do
  psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/$f.sql 2>&1 | grep -v NOTICE || true
done
psql -q -d $DB -t -A -f supabase/tests/community_test.sql 2>&1 | grep -E 'passed|FAIL|\||ERROR' | grep -v '^$' || true
# Apple tokens and report alerts, twice each, then their attacks.
for f in 20261116210000_apple_tokens 20261116220000_report_alerts 20261116210000_apple_tokens 20261116220000_report_alerts; do
  psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/$f.sql 2>&1 | grep -v NOTICE || true
done
psql -q -d $DB -t -A -f supabase/tests/server_test.sql 2>&1 | grep -E 'passed|FAIL|\||ERROR' | grep -v '^$' || true
# The teachers' weekly report, twice, then its attacks.
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116230000_class_week.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116230000_class_week.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -t -A -f supabase/tests/class_week_test.sql 2>&1 | grep -E 'passed|FAIL|\||ERROR' | grep -v '^$' || true
# Initial avatars: people from before, the migration, then its checks (which run it a second time themselves).
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/tests/avatar_before.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116240000_initial_avatars.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -t -A -f supabase/tests/avatar_test.sql 2>&1 | grep -E 'passed|FAIL|\||ERROR' | grep -v '^$' || true
# Push notifications, twice, then their attacks.
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116250000_push.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116250000_push.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -t -A -f supabase/tests/push_test.sql 2>&1 | grep -E 'passed|FAIL|\||ERROR' | grep -v '^$' || true
# One list of report reasons everywhere, twice, then each way of reporting with each reason.
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116260000_report_reasons.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116260000_report_reasons.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -t -A -f supabase/tests/report_reasons_test.sql 2>&1 | grep -E 'passed|FAIL|\||ERROR' | grep -v '^$' || true
# The index a class's page needs, twice; that it is there and is the one the count uses.
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116270000_class_indexes.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116270000_class_indexes.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -t -A -c "select case when exists (select 1 from pg_index i join pg_class c on c.oid = i.indexrelid where i.indrelid = 'public.assignment_done'::regclass and pg_get_indexdef(i.indexrelid) like '%(class_id, student_id)%') then 'class indexes: 1 passed, 0 failed' else 'class indexes: FAIL no index on assignment_done (class_id, student_id)' end" 2>&1 | grep -E 'passed|FAIL|ERROR' || true
# Lighter days for a student's teachers, twice, then who is and is not told.
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116280000_class_pause.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116280000_class_pause.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -t -A -f supabase/tests/class_pause_test.sql 2>&1 | grep -E 'passed|FAIL|\||ERROR' | grep -v '^$' || true
# Pooled ratings (anonymous, opt-in), twice, then their attacks.
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116300000_pooled_ratings.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261116300000_pooled_ratings.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -t -A -f supabase/tests/pooled_test.sql 2>&1 | grep -E 'passed|FAIL|\||ERROR' | grep -v '^$' || true
# Profile photos removed: a photo stored before, the migration twice, then nothing left and nothing added.
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/tests/photos_removed_before.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261118100000_remove_photos.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261118100000_remove_photos.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -t -A -f supabase/tests/photos_removed_test.sql 2>&1 | grep -E 'passed|FAIL|\||ERROR' | grep -v '^$' || true
# Accountability partners, twice, then their attacks.
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261201100000_partners.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261201100000_partners.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -t -A -f supabase/tests/partners_test.sql 2>&1 | grep -E 'passed|FAIL|\||ERROR' | grep -v '^$' || true
# The activity feed, twice, then its attacks.
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261201110000_activity.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261201110000_activity.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -t -A -f supabase/tests/activity_test.sql 2>&1 | grep -E 'passed|FAIL|\||ERROR' | grep -v '^$' || true
# Each phone's daily figures and the calendar boards: days uploaded before, the migration twice, then its attacks.
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/tests/activity_devices_before.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261202100000_activity_devices.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261202100000_activity_devices.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -t -A -f supabase/tests/activity_devices_test.sql 2>&1 | grep -E 'passed|FAIL|\||ERROR' | grep -v '^$' || true
# A streak on a board only while it is current (D2), twice, then its checks.
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261203100000_current_streak.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -v ON_ERROR_STOP=1 -f supabase/migrations/20261203100000_current_streak.sql 2>&1 | grep -v NOTICE || true
psql -q -d $DB -t -A -f supabase/tests/current_streak_test.sql 2>&1 | grep -E 'passed|FAIL|\||ERROR' | grep -v '^$' || true
psql -q -d postgres -c "drop database if exists $DB" >/dev/null
