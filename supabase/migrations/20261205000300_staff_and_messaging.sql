-- Third Umpire Business OS: staff operations, notifications, reports

-- ---------------------------------------------------------------------------
-- Staff identity
-- ---------------------------------------------------------------------------
create or replace function current_staff() returns staff language sql stable security definer set search_path = public as $$
  select * from staff where user_id = auth.uid() and is_active limit 1;
$$;

-- Role rank: owner 3, manager 2, front_desk 1, none 0
create or replace function staff_rank(p_venue uuid) returns int language sql stable security definer set search_path = public as $$
  select coalesce((select case role when 'owner' then 3 when 'manager' then 2 else 1 end
                   from staff where user_id = auth.uid() and is_active and venue_id = p_venue), 0);
$$;

create or replace function require_staff(p_venue uuid, p_min int) returns staff language plpgsql stable security definer set search_path = public as $$
declare s staff;
begin
  select * into s from staff where user_id = auth.uid() and is_active and venue_id = p_venue;
  if not found or (case s.role when 'owner' then 3 when 'manager' then 2 else 1 end) < p_min then
    raise exception 'NOT_ALLOWED' using hint = 'Your role cannot do this';
  end if;
  return s;
end $$;

-- After a staff member signs in by email, link their login to their staff row.
create or replace function claim_staff() returns jsonb language plpgsql security definer set search_path = public as $$
declare s staff;
begin
  update staff set user_id = auth.uid()
  where lower(email) = lower(auth.jwt()->>'email') and user_id is null and is_active
  returning * into s;
  if s.id is null then select * into s from staff where user_id = auth.uid() and is_active; end if;
  if s.id is null then return null; end if;
  return jsonb_build_object('id', s.id, 'name', s.name, 'role', s.role, 'venue_id', s.venue_id);
end $$;

-- ---------------------------------------------------------------------------
-- Staff operations
-- ---------------------------------------------------------------------------
-- p_payment: 'cash' | 'upi_counter' | 'pay_link' | 'unpaid'
create or replace function staff_create_booking(
  p_sport uuid, p_slots jsonb, p_name text, p_phone text, p_source text, p_payment text,
  p_amount_paise int default null, p_notes text default null, p_coupon text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s staff; b bookings; v_set jsonb; v_venue uuid;
begin
  select venue_id into v_venue from sports where id = p_sport;
  s := require_staff(v_venue, 1);
  v_set := venue_settings(v_venue);
  if p_source not in ('owner_app', 'walk_in', 'phone') then raise exception 'BAD_SOURCE'; end if;
  b := create_booking_internal(p_sport, p_slots, coalesce(nullif(trim(p_name), ''), 'Walk-in'), p_phone, p_coupon,
                               p_source, s.id, (v_set->>'pay_link_hold_minutes')::int, true);
  update bookings set notes = p_notes where id = b.id;
  if p_payment in ('cash', 'upi_counter') then
    perform apply_payment(b.id, p_payment, coalesce(p_amount_paise, b.total_paise), null, null, null, s.id, s.id::text);
    if (select status from bookings where id = b.id) = 'held' then
      perform set_booking_status(b.id, 'confirmed', s.id::text);
    end if;
  elsif p_payment = 'unpaid' then
    perform set_booking_status(b.id, 'confirmed', s.id::text);
  elsif p_payment = 'pay_link' then
    perform enqueue_booking_message(b.id, 'payment_request');
  else
    raise exception 'BAD_PAYMENT';
  end if;
  select * into b from bookings where id = b.id;
  return booking_view(b) || jsonb_build_object('token', b.access_token);
end $$;

create or replace function staff_record_payment(p_booking uuid, p_method text, p_amount_paise int)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s staff; b bookings;
begin
  select * into b from bookings where id = p_booking;
  s := require_staff(b.venue_id, 1);
  if p_method not in ('cash', 'upi_counter') then raise exception 'BAD_METHOD'; end if;
  if p_amount_paise <= 0 then raise exception 'BAD_AMOUNT'; end if;
  return apply_payment(p_booking, p_method, p_amount_paise, null, null, null, s.id, s.id::text);
end $$;

create or replace function staff_set_status(p_booking uuid, p_status text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s staff; b bookings;
begin
  select * into b from bookings where id = p_booking;
  s := require_staff(b.venue_id, 1);
  if p_status not in ('checked_in', 'no_show', 'confirmed', 'completed') then raise exception 'BAD_STATUS'; end if;
  b := set_booking_status(p_booking, p_status, s.id::text);
  if p_status = 'no_show' then
    update customers set no_show_count = no_show_count + 1 where id = b.customer_id;
    update reservations set active = false where booking_id = p_booking;
  end if;
  return booking_view(b);
end $$;

-- p_refund_mode: 'policy' | 'full' | 'none'
create or replace function staff_cancel_booking(p_booking uuid, p_reason text, p_refund_mode text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s staff; b bookings;
begin
  select * into b from bookings where id = p_booking;
  s := require_staff(b.venue_id, case when p_refund_mode = 'full' then 2 else 1 end);
  return cancel_booking_internal(p_booking, s.id::text, coalesce(nullif(p_reason, ''), 'Cancelled by venue'), p_refund_mode);
end $$;

create or replace function staff_block(p_courts uuid[], p_from timestamptz, p_to timestamptz, p_reason text, p_note text default null)
returns int language plpgsql security definer set search_path = public as $$
declare s staff; v_venue uuid; n int;
begin
  select venue_id into v_venue from courts where id = p_courts[1];
  s := require_staff(v_venue, 1);
  if p_to <= p_from then raise exception 'BAD_RANGE'; end if;
  begin
    insert into reservations (venue_id, court_id, kind, block_reason, note, during, created_by)
    select v_venue, c, 'block', p_reason, p_note, tstzrange(p_from, p_to), s.id from unnest(p_courts) c;
  exception when exclusion_violation then
    raise exception 'SLOT_TAKEN' using hint = 'A booking or block already covers part of that time';
  end;
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function staff_unblock(p_reservation uuid) returns void language plpgsql security definer set search_path = public as $$
declare r reservations;
begin
  select * into r from reservations where id = p_reservation and kind = 'block';
  if not found then raise exception 'NOT_FOUND'; end if;
  perform require_staff(r.venue_id, 1);
  update reservations set active = false where id = p_reservation;
end $$;

-- Rain-out / maintenance: cancel every booking in range with a full refund, then block the time.
create or replace function staff_rain_out(p_courts uuid[], p_from timestamptz, p_to timestamptz, p_reason text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare s staff; v_venue uuid; r record; n int := 0; v_refund bigint := 0; x jsonb;
begin
  select venue_id into v_venue from courts where id = p_courts[1];
  s := require_staff(v_venue, 2);
  for r in select distinct b.id from bookings b join reservations rs on rs.booking_id = b.id
           where rs.court_id = any (p_courts) and rs.active and rs.during && tstzrange(p_from, p_to)
             and b.status in ('held', 'confirmed') loop
    x := cancel_booking_internal(r.id, s.id::text, coalesce(p_reason, 'Rain'), 'full');
    n := n + 1; v_refund := v_refund + (x->>'refund_paise')::int;
  end loop;
  insert into reservations (venue_id, court_id, kind, block_reason, note, during, created_by)
  select v_venue, c, 'block', 'rain', p_reason, tstzrange(p_from, p_to), s.id from unnest(p_courts) c
  on conflict do nothing;
  return jsonb_build_object('cancelled', n, 'refund_paise', v_refund);
exception when exclusion_violation then
  -- A checked-in or other block overlaps; the cancellations still stand without a new block.
  return jsonb_build_object('cancelled', n, 'refund_paise', v_refund, 'blocked', false);
end $$;

-- Day schedule for the owner app.
create or replace function staff_schedule(p_venue uuid, p_from timestamptz, p_to timestamptz)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  perform require_staff(p_venue, 1);
  return jsonb_build_object(
    'reservations', coalesce((select jsonb_agg(jsonb_build_object(
        'id', r.id, 'court_id', r.court_id, 'kind', r.kind, 'block_reason', r.block_reason, 'note', r.note,
        'starts_at', lower(r.during), 'ends_at', upper(r.during), 'booking_id', r.booking_id,
        'booking', case when b.id is null then null else jsonb_build_object(
          'ref', b.ref, 'status', b.status, 'source', b.source, 'total_paise', b.total_paise, 'paid_paise', b.paid_paise,
          'refunded_paise', b.refunded_paise, 'customer_name', c.name, 'customer_phone', c.phone, 'notes', b.notes,
          'token', b.access_token, 'starts_at', b.starts_at, 'ends_at', b.ends_at) end) order by lower(r.during))
      from reservations r left join bookings b on b.id = r.booking_id left join customers c on c.id = b.customer_id
      where r.venue_id = p_venue and r.during && tstzrange(p_from, p_to)
        and (r.active or b.status in ('no_show'))), '[]'::jsonb));
end $$;

create or replace function staff_dashboard(p_venue uuid, p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_tz text := venue_tz(p_venue); v_from timestamptz; v_to timestamptz; v_capacity numeric; v_used numeric;
begin
  perform require_staff(p_venue, 2);
  v_from := p_from::timestamp at time zone v_tz;
  v_to := (p_to + 1)::timestamp at time zone v_tz;
  select coalesce(sum(extract(epoch from (s.ends_at - s.starts_at))), 0) into v_capacity
  from courts c cross join generate_series(p_from, p_to, interval '1 day') d cross join lateral court_slots(c.id, d::date) s
  where c.venue_id = p_venue and c.is_active;
  select coalesce(sum(extract(epoch from (least(upper(r.during), v_to) - greatest(lower(r.during), v_from)))), 0) into v_used
  from reservations r join bookings b on b.id = r.booking_id
  where r.venue_id = p_venue and r.active and r.kind = 'booking' and b.status in ('confirmed', 'checked_in', 'completed')
    and r.during && tstzrange(v_from, v_to);
  return jsonb_build_object(
    'collected_paise', (select coalesce(sum(amount_paise), 0) from payments p where p.venue_id = p_venue and p.status = 'captured' and p.captured_at >= v_from and p.captured_at < v_to),
    'refunded_paise', (select coalesce(sum(amount_paise), 0) from refunds f where f.venue_id = p_venue and f.status in ('processed', 'manual', 'pending', 'processing') and f.created_at >= v_from and f.created_at < v_to),
    'by_method', coalesce((select jsonb_object_agg(method, total) from (select method, sum(amount_paise) total from payments p
                  where p.venue_id = p_venue and p.status = 'captured' and p.captured_at >= v_from and p.captured_at < v_to group by method) m), '{}'::jsonb),
    'bookings', (select count(*) from bookings b where b.venue_id = p_venue and b.starts_at >= v_from and b.starts_at < v_to and b.status in ('confirmed', 'checked_in', 'completed')),
    'booked_value_paise', (select coalesce(sum(total_paise), 0) from bookings b where b.venue_id = p_venue and b.starts_at >= v_from and b.starts_at < v_to and b.status in ('confirmed', 'checked_in', 'completed')),
    'dues_paise', (select coalesce(sum(greatest(total_paise - paid_paise, 0)), 0) from bookings b where b.venue_id = p_venue and b.starts_at >= v_from and b.starts_at < v_to and b.status in ('confirmed', 'checked_in', 'completed')),
    'cancelled', (select count(*) from bookings b where b.venue_id = p_venue and b.starts_at >= v_from and b.starts_at < v_to and b.status = 'cancelled'),
    'no_shows', (select count(*) from bookings b where b.venue_id = p_venue and b.starts_at >= v_from and b.starts_at < v_to and b.status = 'no_show'),
    'occupancy_pct', case when v_capacity = 0 then 0 else round(100 * v_used / v_capacity, 1) end,
    'by_source', coalesce((select jsonb_object_agg(source, n) from (select source, count(*) n from bookings b where b.venue_id = p_venue and b.starts_at >= v_from and b.starts_at < v_to and b.status in ('confirmed', 'checked_in', 'completed') group by source) q), '{}'::jsonb),
    'by_hour', coalesce((select jsonb_object_agg(h, n) from (select extract(hour from lower(r.during) at time zone v_tz)::int h, count(*) n from reservations r join bookings b on b.id = r.booking_id
                  where r.venue_id = p_venue and r.active and b.status in ('confirmed', 'checked_in', 'completed') and r.during && tstzrange(v_from, v_to) group by 1) q), '{}'::jsonb),
    'daily', coalesce((select jsonb_agg(jsonb_build_object('date', d::date,
                  'collected_paise', (select coalesce(sum(amount_paise), 0) from payments p where p.venue_id = p_venue and p.status = 'captured'
                      and p.captured_at >= d::timestamp at time zone v_tz and p.captured_at < (d + interval '1 day')::timestamp at time zone v_tz),
                  'bookings', (select count(*) from bookings b where b.venue_id = p_venue and b.status in ('confirmed', 'checked_in', 'completed')
                      and b.starts_at >= d::timestamp at time zone v_tz and b.starts_at < (d + interval '1 day')::timestamp at time zone v_tz)) order by d)
               from generate_series(p_from, p_to, interval '1 day') d), '[]'::jsonb));
end $$;

-- ---------------------------------------------------------------------------
-- Notifications: templates rendered into the outbox
-- ---------------------------------------------------------------------------
create or replace function render_template(p_body text, p_vars jsonb) returns text language plpgsql immutable as $$
declare k text; v text; out text := p_body;
begin
  for k, v in select key, value from jsonb_each_text(p_vars) loop
    out := replace(out, '{{' || k || '}}', coalesce(v, ''));
  end loop;
  return out;
end $$;

create or replace function format_inr(p_paise bigint) returns text language sql immutable as $$
  select '₹' || to_char(p_paise / 100.0, 'FM99,99,99,990') || case when p_paise % 100 <> 0 then '.' || lpad((abs(p_paise) % 100)::text, 2, '0') else '' end;
$$;

create or replace function booking_vars(p_booking uuid) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'name', coalesce(c.name, 'there'), 'ref', b.ref, 'sport', sp.name,
    'courts', (select string_agg(distinct ct.name, ', ') from reservations r join courts ct on ct.id = r.court_id where r.booking_id = b.id),
    'date', to_char(b.starts_at at time zone v.timezone, 'Dy DD Mon'),
    'time', lower(to_char(b.starts_at at time zone v.timezone, 'FMHH12:MI AM')) || ' to ' || lower(to_char(b.ends_at at time zone v.timezone, 'FMHH12:MI AM')),
    'total', format_inr(b.total_paise), 'paid', format_inr(b.paid_paise),
    'due', format_inr(greatest(b.total_paise - b.paid_paise, 0)),
    'amount_due_now', format_inr(greatest(b.amount_due_now_paise - b.paid_paise, 0)),
    'refund', format_inr(b.refunded_paise),
    'venue', v.name, 'venue_phone', coalesce(v.phone, ''), 'map_url', coalesce(v.map_url, ''),
    'link', rtrim(venue_settings(v.id)->>'public_url', '/') || '/b/' || b.access_token,
    'review_url', coalesce(venue_settings(v.id)->>'review_url', ''),
    'customer_phone', c.phone, 'status', b.status, 'source', b.source)
  from bookings b join customers c on c.id = b.customer_id join sports sp on sp.id = b.sport_id join venues v on v.id = b.venue_id
  where b.id = p_booking;
$$;

create or replace function enqueue_message(p_venue uuid, p_event text, p_recipient text, p_vars jsonb, p_booking uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare t message_templates;
begin
  select * into t from message_templates where venue_id = p_venue and event = p_event and channel = 'whatsapp' and is_active
  order by (language = 'en') desc limit 1;
  if not found or coalesce(p_recipient, '') = '' then return; end if;
  -- For an approved Meta template, parameters are positional: the order the {{names}} appear in the body.
  insert into outbox (venue_id, event, channel, recipient, booking_id, body, template_name, template_params)
  values (p_venue, p_event, 'whatsapp', p_recipient, p_booking, render_template(t.body, p_vars), t.meta_template_name,
          case when t.meta_template_name is null then p_vars
               else coalesce((select jsonb_agg(coalesce(p_vars->>m[1], '') order by ord)
                              from regexp_matches(t.body, '\{\{(\w+)\}\}', 'g') with ordinality as x(m, ord)), '[]'::jsonb) end);
end $$;

create or replace function enqueue_booking_message(p_booking uuid, p_event text) returns void
language plpgsql security definer set search_path = public as $$
declare v jsonb; b bookings; c customers;
begin
  select * into b from bookings where id = p_booking;
  select * into c from customers where id = b.customer_id;
  if not c.whatsapp_opt_in then return; end if;
  v := booking_vars(p_booking);
  perform enqueue_message(b.venue_id, p_event, c.phone, v, p_booking);
end $$;

create or replace function notify_owner(p_venue uuid, p_event text, p_vars jsonb, p_booking uuid default null) returns void
language plpgsql security definer set search_path = public as $$
declare ph text;
begin
  for ph in select jsonb_array_elements_text(venue_settings(p_venue)->'owner_alert_phones') loop
    perform enqueue_message(p_venue, p_event, normalize_phone(ph), p_vars, p_booking);
  end loop;
end $$;

-- Status changes drive customer and owner messages.
create or replace function bookings_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.status is distinct from old.status then
    if new.status = 'confirmed' and old.status = 'held' then
      perform enqueue_booking_message(new.id, 'booking_confirmed');
      perform notify_owner(new.venue_id, 'owner_new_booking', booking_vars(new.id), new.id);
    elsif new.status = 'cancelled' then
      perform enqueue_booking_message(new.id, 'booking_cancelled');
      perform notify_owner(new.venue_id, 'owner_cancellation', booking_vars(new.id), new.id);
    end if;
  end if;
  return new;
end $$;
create trigger bookings_notify after update on bookings for each row execute function bookings_notify();

create or replace function refunds_notify() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'processed' and (tg_op = 'INSERT' or old.status is distinct from 'processed') then
    perform enqueue_message(new.venue_id, 'refund_processed',
      (select c.phone from bookings b join customers c on c.id = b.customer_id where b.id = new.booking_id),
      booking_vars(new.booking_id) || jsonb_build_object('refund', format_inr(new.amount_paise)), new.booking_id);
  end if;
  return new;
end $$;
create trigger refunds_notify after insert or update on refunds for each row execute function refunds_notify();

-- Keep customer stats current.
create or replace function customers_stats() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'confirmed' and old.status is distinct from 'confirmed' and old.status not in ('checked_in', 'completed') then
    update customers set booking_count = booking_count + 1, last_booking_at = greatest(coalesce(last_booking_at, new.starts_at), new.starts_at)
    where id = new.customer_id;
  end if;
  if new.paid_paise <> old.paid_paise or new.refunded_paise <> old.refunded_paise then
    update customers set total_spend_paise = total_spend_paise + (new.paid_paise - old.paid_paise) - (new.refunded_paise - old.refunded_paise)
    where id = new.customer_id;
  end if;
  return new;
end $$;
create trigger customers_stats after update on bookings for each row execute function customers_stats();

-- Reminders, review requests, daily summary (called by cron every few minutes).
create or replace function queue_scheduled_messages() returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select b.id, b.venue_id from bookings b
           where b.status = 'confirmed' and b.reminder_sent_at is null
             and b.starts_at > now()
             and b.starts_at <= now() + make_interval(mins => (venue_settings(b.venue_id)->>'reminder_minutes_before')::int)
             and b.created_at < b.starts_at - interval '20 minutes'
           for update skip locked loop
    perform enqueue_booking_message(r.id, 'reminder');
    update bookings set reminder_sent_at = now() where id = r.id;
    n := n + 1;
  end loop;
  for r in select b.id, b.customer_id from bookings b
           where b.status in ('completed', 'checked_in') and b.review_request_sent_at is null
             and coalesce(venue_settings(b.venue_id)->>'review_url', '') <> ''
             and b.ends_at <= now() - make_interval(mins => (venue_settings(b.venue_id)->>'review_request_minutes_after')::int)
             and b.ends_at > now() - interval '1 day'
           for update skip locked loop
    -- At most one review request per customer per 30 days.
    if not exists (select 1 from bookings x where x.customer_id = r.customer_id and x.review_request_sent_at > now() - interval '30 days') then
      perform enqueue_booking_message(r.id, 'review_request');
      n := n + 1;
    end if;
    update bookings set review_request_sent_at = now() where id = r.id;
  end loop;
  return n;
end $$;

create or replace function queue_daily_summary(p_venue uuid default null) returns void language plpgsql security definer set search_path = public as $$
declare v venues; d date; vars jsonb; v_tz text;
begin
  for v in select * from venues where (p_venue is null or id = p_venue) loop
    if not (venue_settings(v.id)->>'daily_summary_enabled')::boolean then continue; end if;
    v_tz := v.timezone;
    d := (now() at time zone v_tz)::date;
    select jsonb_build_object(
      'date', to_char(d, 'Dy DD Mon'),
      'bookings', (select count(*) from bookings b where b.venue_id = v.id and b.status in ('confirmed','checked_in','completed') and (b.starts_at at time zone v_tz)::date = d),
      'collected', format_inr((select coalesce(sum(amount_paise),0) from payments p where p.venue_id = v.id and p.status = 'captured' and (p.captured_at at time zone v_tz)::date = d)),
      'online', format_inr((select coalesce(sum(amount_paise),0) from payments p where p.venue_id = v.id and p.status = 'captured' and p.method in ('razorpay','simulated') and (p.captured_at at time zone v_tz)::date = d)),
      'counter', format_inr((select coalesce(sum(amount_paise),0) from payments p where p.venue_id = v.id and p.status = 'captured' and p.method in ('cash','upi_counter') and (p.captured_at at time zone v_tz)::date = d)),
      'cancelled', (select count(*) from bookings b where b.venue_id = v.id and b.status = 'cancelled' and (b.cancelled_at at time zone v_tz)::date = d),
      'tomorrow', (select count(*) from bookings b where b.venue_id = v.id and b.status = 'confirmed' and (b.starts_at at time zone v_tz)::date = d + 1),
      'dues', format_inr((select coalesce(sum(greatest(total_paise - paid_paise, 0)),0) from bookings b where b.venue_id = v.id and b.status in ('confirmed','checked_in','completed') and (b.starts_at at time zone v_tz)::date = d)),
      'venue', v.name) into vars;
    perform notify_owner(v.id, 'owner_daily_summary', vars);
  end loop;
end $$;

-- Outbox claim/complete for the dispatcher edge function (service role only).
create or replace function claim_outbox(p_limit int default 20) returns setof outbox language sql security definer set search_path = public as $$
  update outbox set status = 'sending', attempts = attempts + 1
  where id in (select id from outbox where status in ('pending', 'failed') and next_attempt_at <= now() and attempts < 4
               order by id limit p_limit for update skip locked)
  returning *;
$$;

create or replace function complete_outbox(p_id bigint, p_ok boolean, p_provider_id text, p_error text) returns void
language sql security definer set search_path = public as $$
  update outbox set
    status = case when p_ok then 'sent' when attempts >= 4 then 'failed' else 'failed' end,
    provider_message_id = coalesce(p_provider_id, provider_message_id), error = p_error,
    sent_at = case when p_ok then now() else sent_at end,
    next_attempt_at = case when p_ok then next_attempt_at else now() + make_interval(mins => power(3, attempts)::int) end
  where id = p_id;
$$;

-- ---------------------------------------------------------------------------
-- Audit trail for configuration and money
-- ---------------------------------------------------------------------------
create or replace function audit_row() returns trigger language plpgsql security definer set search_path = public as $$
declare v_row jsonb := to_jsonb(coalesce(new, old));
begin
  insert into audit_log (venue_id, actor, table_name, row_id, action, before, after)
  values ((v_row->>'venue_id')::uuid, auth.uid(), tg_table_name, v_row->>'id', lower(tg_op),
          case when tg_op <> 'INSERT' then to_jsonb(old) end, case when tg_op <> 'DELETE' then to_jsonb(new) end);
  return coalesce(new, old);
end $$;

do $$
declare t text;
begin
  foreach t in array array['sports','courts','opening_hours','closures','price_rules','coupons','staff','message_templates','refunds'] loop
    execute format('create trigger %I_audit after insert or update or delete on %I for each row execute function audit_row()', t, t);
  end loop;
end $$;

create or replace function venues_audit() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into audit_log (venue_id, actor, table_name, row_id, action, before, after)
  values (new.id, auth.uid(), 'venues', new.id::text, 'update', to_jsonb(old), to_jsonb(new));
  return new;
end $$;
create trigger venues_audit after update on venues for each row execute function venues_audit();
