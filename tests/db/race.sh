#!/usr/bin/env bash
# Fires 10 simultaneous bookings for the same slot; exactly one must succeed.
set -uo pipefail
DB=${TEST_DB:-tu_test}
PSQL=${PSQL:-"sudo -u postgres psql"}
D=$($PSQL -tAq -d $DB -c "select (now() at time zone 'Asia/Kolkata')::date + 5")
SQL="set role anon; select create_hold('00000000-0000-4000-8000-000000000102', jsonb_build_array(jsonb_build_object('court_id','00000000-0000-4000-8000-000000000202','starts_at',(date '$D' + time '20:00') at time zone 'Asia/Kolkata')), 'Racer', '98000000%s', null);"
for i in $(seq 10 19); do ( $PSQL -tAq -d $DB -c "$(printf "$SQL" $i)" >/dev/null 2>&1 && echo ok || echo fail ) & done | sort | uniq -c
wait
N=$($PSQL -tAq -d $DB -c "select count(*) from reservations r where r.active and r.court_id='00000000-0000-4000-8000-000000000202' and lower(r.during) = (date '$D' + time '20:00') at time zone 'Asia/Kolkata'")
[ "$N" = "1" ] && echo "RACE TEST PASSED (1 reservation)" || { echo "RACE TEST FAILED ($N reservations)"; exit 1; }
