-- Booking engine tests. Run with: npm run test:db  (needs a local Postgres 15+)
\set ON_ERROR_STOP 1
\set QUIET 1
set client_min_messages = warning;

create temp table t (k text primary key, v jsonb);
grant all on t to anon, authenticated;

-- Pick a date 3 days ahead (local), so cancellation is > 24h away.
insert into t values ('day', to_jsonb(((now() at time zone 'Asia/Kolkata')::date + 3)));
insert into t values ('cricket', '"00000000-0000-4000-8000-000000000101"'), ('pickle', '"00000000-0000-4000-8000-000000000102"'),
  ('turf', '"00000000-0000-4000-8000-000000000201"'), ('c1', '"00000000-0000-4000-8000-000000000202"');

\echo 'test 1: availability grid and prices'
set role anon;
do $$
declare n int; p int;
begin
  select count(*), min(price_paise) into n, p from get_availability((select v#>>'{}' from t where k='cricket')::uuid, (select (v#>>'{}')::date from t where k='day'));
  assert n = 38, format('expected 38 half-hour slots 5am-midnight, got %s', n);
  assert p = 55000, format('expected 55000 paise, got %s', p);
  assert (select public_catalog()->'venue'->>'name') = 'Third Umpire';
end $$;

\echo 'test 2: anon cannot read tables directly'
do $$
begin
  begin
    perform count(*) from bookings;
    assert false, 'anon read bookings';
  exception when insufficient_privilege then null;
  end;
end $$;

\echo 'test 3: hold, double-booking refused, simulated payment confirms'
do $$
declare d date := (select (v#>>'{}')::date from t where k='day'); s1 timestamptz; s2 timestamptz; h jsonb; ok boolean := false; r jsonb;
begin
  s1 := (d + time '19:00') at time zone 'Asia/Kolkata';
  s2 := (d + time '19:30') at time zone 'Asia/Kolkata';
  h := create_hold('00000000-0000-4000-8000-000000000101',
        jsonb_build_array(jsonb_build_object('court_id','00000000-0000-4000-8000-000000000201','starts_at',s1),
                          jsonb_build_object('court_id','00000000-0000-4000-8000-000000000201','starts_at',s2)),
        'Rahul', '98765 43210', null);
  assert h->>'status' = 'held';
  assert (h->>'total_paise')::int = 110000, 'two slots should cost 110000';
  insert into t values ('h1', h);
  begin
    perform create_hold('00000000-0000-4000-8000-000000000101',
        jsonb_build_array(jsonb_build_object('court_id','00000000-0000-4000-8000-000000000201','starts_at',s2),
                          jsonb_build_object('court_id','00000000-0000-4000-8000-000000000201','starts_at',s2 + interval '30 min')),
        'Amit', '9123456789', null);
  exception when others then ok := sqlerrm = 'SLOT_TAKEN';
  end;
  assert ok, 'overlapping hold must fail with SLOT_TAKEN';
  r := simulate_payment(h->>'token');
  assert r->>'status' = 'confirmed', format('expected confirmed, got %s', r);
  assert (get_booking(h->>'token')->>'paid_paise')::int = 110000;
  assert (select count(*) from get_availability('00000000-0000-4000-8000-000000000101', d) where status = 'booked') = 2;
end $$;

\echo 'test 4: invalid slots are refused'
do $$
declare d date := (select (v#>>'{}')::date from t where k='day'); ok boolean := false;
begin
  begin
    perform create_hold('00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('court_id','00000000-0000-4000-8000-000000000201','starts_at',(d + time '19:10') at time zone 'Asia/Kolkata'),
                        jsonb_build_object('court_id','00000000-0000-4000-8000-000000000201','starts_at',(d + time '19:40') at time zone 'Asia/Kolkata')),
      'X', '9000000001', null);
  exception when others then ok := sqlerrm = 'SLOT_INVALID';
  end;
  assert ok, 'misaligned slot must be refused';
  ok := false;
  begin
    perform create_hold('00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('court_id','00000000-0000-4000-8000-000000000201','starts_at',(d + time '03:00') at time zone 'Asia/Kolkata'),
                        jsonb_build_object('court_id','00000000-0000-4000-8000-000000000201','starts_at',(d + time '03:30') at time zone 'Asia/Kolkata')),
      'X', '9000000001', null);
  exception when others then ok := sqlerrm = 'SLOT_INVALID';
  end;
  assert ok, 'slot outside opening hours must be refused';
  ok := false;
  begin
    perform create_hold('00000000-0000-4000-8000-000000000101',
      jsonb_build_array(jsonb_build_object('court_id','00000000-0000-4000-8000-000000000201','starts_at',(d + time '10:00') at time zone 'Asia/Kolkata')),
      'X', '9000000001', null);
  exception when others then ok := sqlerrm = 'SLOT_COUNT';
  end;
  assert ok, 'box cricket needs at least 2 slots';
end $$;

\echo 'test 5: coupon FIRSTPLAY gives 10% capped at Rs 200, once per customer'
do $$
declare d date := (select (v#>>'{}')::date from t where k='day'); h jsonb; ok boolean := false;
  sl jsonb := jsonb_build_array(jsonb_build_object('court_id','00000000-0000-4000-8000-000000000202','starts_at',(d + time '07:00') at time zone 'Asia/Kolkata'));
begin
  assert (quote_slots('00000000-0000-4000-8000-000000000102', sl, 'firstplay')->>'discount_paise')::int = 3000;
  h := create_hold('00000000-0000-4000-8000-000000000102', sl, 'Neha', '9811111111', 'FIRSTPLAY');
  assert (h->>'total_paise')::int = 27000, format('got %s', h);
  begin
    perform create_hold('00000000-0000-4000-8000-000000000102',
      jsonb_build_array(jsonb_build_object('court_id','00000000-0000-4000-8000-000000000203','starts_at',(d + time '07:00') at time zone 'Asia/Kolkata')),
      'Neha', '9811111111', 'FIRSTPLAY');
  exception when others then ok := sqlerrm = 'COUPON_ALREADY_USED';
  end;
  assert ok, 'coupon reuse must fail';
end $$;

\echo 'test 6: customer cancels more than 24h ahead, gets full refund, slots reopen'
do $$
declare h jsonb := (select v from t where k='h1'); r jsonb; d date := (select (v#>>'{}')::date from t where k='day');
begin
  assert (get_booking(h->>'token')->>'refund_if_cancelled_paise')::int = 110000;
  r := cancel_my_booking(h->>'token');
  assert (r->>'refund_paise')::int = 110000, format('got %s', r);
  assert get_booking(h->>'token')->>'status' = 'cancelled';
  assert (select count(*) from get_availability('00000000-0000-4000-8000-000000000101', d) where status = 'booked') = 0;
end $$;
reset role;

do $$
begin
  assert (select count(*) from outbox where event = 'booking_confirmed') = 1, 'confirmation queued';
  assert (select count(*) from outbox where event = 'booking_cancelled') = 1, 'cancellation queued';
  assert (select count(*) from outbox where event = 'refund_processed') = 1, 'simulated refund processed message queued';
  assert (select body from outbox where event = 'booking_confirmed') like '%Turf 1%', 'message names the court';
  assert (select status from refunds limit 1) = 'processed';
end $$;

\echo 'test 7: unpaid holds expire and free the slot; a late payment for a taken slot is refunded'
do $$
declare d date := (select (v#>>'{}')::date from t where k='day'); h jsonb; h2 jsonb; r jsonb;
  sl jsonb := jsonb_build_array(jsonb_build_object('court_id','00000000-0000-4000-8000-000000000203','starts_at',(d + time '09:00') at time zone 'Asia/Kolkata'));
begin
  h := create_hold('00000000-0000-4000-8000-000000000102', sl, 'Late Payer', '9822222222', null);
  update bookings set hold_expires_at = now() - interval '1 minute' where id = (h->>'booking_id')::uuid;
  assert expire_holds() >= 1;
  assert (select status from bookings where id = (h->>'booking_id')::uuid) = 'expired';
  h2 := create_hold('00000000-0000-4000-8000-000000000102', sl, 'Quick', '9833333333', null);
  r := apply_payment((h->>'booking_id')::uuid, 'razorpay', 30000, 'order_x', 'pay_x', null, null, 'webhook');
  assert r->>'status' = 'refunded', format('got %s', r);
  assert (select status from refunds where booking_id = (h->>'booking_id')::uuid) = 'pending', 'razorpay refund queued';
  -- Replaying the same webhook is harmless.
  r := apply_payment((h->>'booking_id')::uuid, 'razorpay', 30000, 'order_x', 'pay_x', null, null, 'webhook');
  assert r->>'status' = 'duplicate';
end $$;

\echo 'test 8: staff roles: walk-in with cash, front desk cannot change prices, owner can'
insert into staff (venue_id, user_id, email, name, role) values
  ('00000000-0000-4000-8000-000000000001', null, 'owner@example.com', 'Owner', 'owner'),
  ('00000000-0000-4000-8000-000000000001', '11111111-1111-4111-8111-111111111111', 'desk@example.com', 'Desk', 'front_desk');

set role authenticated;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","email":"OWNER@example.com"}', false);
do $$
declare d date := (select (v#>>'{}')::date from t where k='day'); s jsonb; b jsonb;
begin
  s := claim_staff();
  assert s->>'role' = 'owner', format('claim failed: %s', s);
  b := staff_create_booking('00000000-0000-4000-8000-000000000101',
     jsonb_build_array(jsonb_build_object('court_id','00000000-0000-4000-8000-000000000201','starts_at',(d + time '21:00') at time zone 'Asia/Kolkata'),
                       jsonb_build_object('court_id','00000000-0000-4000-8000-000000000201','starts_at',(d + time '21:30') at time zone 'Asia/Kolkata')),
     'Walk-in team', '9844444444', 'walk_in', 'cash', null, 'Paid cash at desk', null);
  assert b->>'status' = 'confirmed', format('got %s', b);
  assert (b->>'paid_paise')::int = 110000;
  update price_rules set price_paise = 60000 where sport_id = '00000000-0000-4000-8000-000000000101';
  assert (select price_paise from price_rules where sport_id = '00000000-0000-4000-8000-000000000101' limit 1) = 60000, 'owner can edit prices';
  assert (staff_dashboard('00000000-0000-4000-8000-000000000001', d, d)->>'bookings')::int = 1;
  assert jsonb_array_length(staff_schedule('00000000-0000-4000-8000-000000000001', now(), now() + interval '5 days')->'reservations') >= 2;
end $$;

select set_config('request.jwt.claims', '{"sub":"11111111-1111-4111-8111-111111111111","email":"desk@example.com"}', false);
do $$
declare n int; ok boolean := false;
begin
  update price_rules set price_paise = 1 where sport_id = '00000000-0000-4000-8000-000000000101';
  get diagnostics n = row_count;
  assert n = 0, 'front desk must not change prices';
  begin
    perform staff_dashboard('00000000-0000-4000-8000-000000000001', current_date, current_date);
  exception when others then ok := sqlerrm = 'NOT_ALLOWED';
  end;
  assert ok, 'front desk cannot see money dashboard';
end $$;

select set_config('request.jwt.claims', '{"sub":"33333333-3333-4333-8333-333333333333","email":"stranger@example.com"}', false);
do $$
begin
  assert claim_staff() is null, 'stranger is not staff';
  assert (select count(*) from bookings) = 0, 'stranger sees no bookings';
end $$;
reset role;

\echo 'test 9: rain-out cancels and refunds every booking in range, then blocks the court'
set role authenticated;
select set_config('request.jwt.claims', '{"sub":"22222222-2222-4222-8222-222222222222","email":"owner@example.com"}', false);
do $$
declare d date := (select (v#>>'{}')::date from t where k='day'); r jsonb;
begin
  r := staff_rain_out(array['00000000-0000-4000-8000-000000000201']::uuid[], (d + time '18:00') at time zone 'Asia/Kolkata', (d + time '24:00') at time zone 'Asia/Kolkata', 'Heavy rain');
  assert (r->>'cancelled')::int = 1, format('got %s', r);
  assert (r->>'refund_paise')::int = 110000;
end $$;
reset role;
do $$
declare d date := (select (v#>>'{}')::date from t where k='day');
begin
  assert (select count(*) from get_availability('00000000-0000-4000-8000-000000000101', d) where status = 'booked') = 12, 'rain block covers 6pm to midnight';
  assert (select status from refunds where reason = 'Heavy rain') = 'manual', 'cash refunds are marked manual for the desk';
end $$;

\echo 'test 10: reminders are queued once inside the reminder window'
do $$
declare h jsonb; s timestamptz;
begin
  -- A pickleball slot starting about 90 minutes from now (rounded up to the next half hour).
  s := date_trunc('hour', now()) + interval '90 minutes' + (case when extract(minute from now()) >= 30 then interval '30 minutes' else interval '0' end);
  if (s at time zone 'Asia/Kolkata')::time < time '05:00' or (s at time zone 'Asia/Kolkata')::time >= time '23:30' then
    raise notice 'skipping reminder test outside opening hours'; return;
  end if;
  h := create_hold('00000000-0000-4000-8000-000000000102',
     jsonb_build_array(jsonb_build_object('court_id','00000000-0000-4000-8000-000000000202','starts_at', s)), 'Soon', '9855555555', null);
  perform simulate_payment(h->>'token');
  update bookings set created_at = now() - interval '1 day' where id = (h->>'booking_id')::uuid;
  perform queue_scheduled_messages();
  perform queue_scheduled_messages();
  assert (select count(*) from outbox where event = 'reminder' and booking_id = (h->>'booking_id')::uuid) = 1;
end $$;

\echo 'test 11: approved Meta templates get positional parameters in body order'
do $$
declare o outbox;
begin
  update message_templates set meta_template_name = 'booking_confirmed_v1', body = 'Hi {{name}}, {{sport}} on {{date}}. Ref {{ref}}.' where event = 'booking_confirmed';
  perform enqueue_booking_message((select id from bookings where status = 'confirmed' limit 1), 'booking_confirmed');
  select * into o from outbox where template_name = 'booking_confirmed_v1' order by id desc limit 1;
  assert jsonb_typeof(o.template_params) = 'array' and jsonb_array_length(o.template_params) = 4, format('got %s', o.template_params);
  assert o.template_params->>1 in ('Box Cricket', 'Pickleball'), format('second param should be the sport, got %s', o.template_params);
end $$;

\echo 'ALL DATABASE TESTS PASSED'
