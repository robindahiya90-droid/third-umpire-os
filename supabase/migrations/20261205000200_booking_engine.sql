-- Third Umpire Business OS: booking engine, pricing, payments state machine

-- ---------------------------------------------------------------------------
-- Settings with defaults. Owner edits venues.settings; anything missing falls back here.
-- ---------------------------------------------------------------------------
create or replace function default_settings() returns jsonb language sql immutable as $$
  select jsonb_build_object(
    'hold_minutes', 10,
    'pay_link_hold_minutes', 30,
    'booking_window_days', 14,
    'min_lead_minutes', 0,
    'advance_percent', 100,
    'cancellation_policy', jsonb_build_array(
      jsonb_build_object('hours_before', 24, 'refund_percent', 100),
      jsonb_build_object('hours_before', 6, 'refund_percent', 50),
      jsonb_build_object('hours_before', 0, 'refund_percent', 0)),
    'allow_customer_cancel', true,
    'reminder_minutes_before', 120,
    'review_request_minutes_after', 60,
    'review_url', '',
    'owner_alert_phones', jsonb_build_array(),
    'daily_summary_enabled', true,
    'payment_mode', 'simulated',      -- 'simulated' (demo) or 'razorpay'
    'public_url', 'http://localhost:5173',
    'currency_symbol', '₹'
  );
$$;

create or replace function venue_settings(p_venue uuid) returns jsonb language sql stable as $$
  select default_settings() || coalesce((select settings from venues where id = p_venue), '{}'::jsonb);
$$;

create or replace function venue_tz(p_venue uuid) returns text language sql stable as $$
  select coalesce((select timezone from venues where id = p_venue), 'Asia/Kolkata');
$$;

create or replace function normalize_phone(p text) returns text language plpgsql immutable as $$
declare d text := regexp_replace(coalesce(p, ''), '\D', '', 'g');
begin
  if length(d) = 10 then d := '91' || d; end if;
  if length(d) = 11 and left(d, 1) = '0' then d := '91' || substr(d, 2); end if;
  if length(d) < 11 or length(d) > 15 then raise exception 'INVALID_PHONE' using hint = 'Enter a 10-digit mobile number'; end if;
  return d;
end $$;

-- ---------------------------------------------------------------------------
-- Pricing
-- ---------------------------------------------------------------------------
create or replace function price_for_slot(p_court uuid, p_start timestamptz) returns int language plpgsql stable as $$
declare
  c record; v_local timestamp; v_price int;
begin
  select ct.id, ct.sport_id, ct.venue_id, s.default_price_paise into c
  from courts ct join sports s on s.id = ct.sport_id where ct.id = p_court;
  v_local := p_start at time zone venue_tz(c.venue_id);
  select r.price_paise into v_price
  from price_rules r
  where r.is_active and r.sport_id = c.sport_id
    and (r.court_id is null or r.court_id = p_court)
    and extract(dow from v_local)::int = any (r.weekdays)
    and v_local::time >= r.start_time and v_local::time < r.end_time
    and (r.date_from is null or v_local::date >= r.date_from)
    and (r.date_to is null or v_local::date <= r.date_to)
  order by r.priority desc, (r.court_id is not null) desc, r.created_at desc
  limit 1;
  return coalesce(v_price, c.default_price_paise);
end $$;

-- ---------------------------------------------------------------------------
-- Slot generation and availability
-- ---------------------------------------------------------------------------
-- All slots a court offers on a local date, ignoring bookings.
create or replace function court_slots(p_court uuid, p_date date)
returns table (court_id uuid, starts_at timestamptz, ends_at timestamptz) language plpgsql stable as $$
declare
  c record; v_tz text; h record; v_step interval; v_t timestamp; v_end timestamp; v_has_court_hours boolean;
begin
  select ct.id, ct.venue_id, s.slot_minutes into c
  from courts ct join sports s on s.id = ct.sport_id
  where ct.id = p_court and ct.is_active and s.is_active;
  if not found then return; end if;
  if exists (select 1 from closures cl where cl.venue_id = c.venue_id and cl.date = p_date) then return; end if;
  v_tz := venue_tz(c.venue_id);
  v_step := make_interval(mins => c.slot_minutes);
  v_has_court_hours := exists (select 1 from opening_hours oh where oh.court_id = p_court and oh.weekday = extract(dow from p_date)::int);
  for h in
    select oh.opens_at, oh.closes_at from opening_hours oh
    where oh.venue_id = c.venue_id and oh.weekday = extract(dow from p_date)::int
      and (case when v_has_court_hours then oh.court_id = p_court else oh.court_id is null end)
    order by oh.opens_at
  loop
    v_t := p_date + h.opens_at;
    v_end := p_date + h.closes_at; -- '24:00' rolls to next midnight
    while v_t + v_step <= v_end loop
      court_id := p_court;
      starts_at := v_t at time zone v_tz;
      ends_at := (v_t + v_step) at time zone v_tz;
      return next;
      v_t := v_t + v_step;
    end loop;
  end loop;
end $$;

-- Public availability grid for one sport on one local date.
create or replace function get_availability(p_sport uuid, p_date date)
returns table (court_id uuid, court_name text, starts_at timestamptz, ends_at timestamptz, price_paise int, status text)
language plpgsql stable security definer set search_path = public as $$
declare
  v_venue uuid; v_set jsonb; v_lead interval; v_window int; v_tz text;
begin
  select venue_id into v_venue from sports where id = p_sport and is_active;
  if v_venue is null then return; end if;
  v_set := venue_settings(v_venue);
  v_tz := venue_tz(v_venue);
  v_lead := make_interval(mins => (v_set->>'min_lead_minutes')::int);
  v_window := (v_set->>'booking_window_days')::int;
  if p_date < (now() at time zone v_tz)::date or p_date > (now() at time zone v_tz)::date + v_window then
    return;
  end if;
  return query
  select ct.id, ct.name, s.starts_at, s.ends_at, price_for_slot(ct.id, s.starts_at),
    case
      when s.starts_at < now() + v_lead then 'past'
      when exists (select 1 from reservations r where r.court_id = ct.id and r.active
                   and r.during && tstzrange(s.starts_at, s.ends_at)) then 'booked'
      else 'available'
    end
  from courts ct
  cross join lateral court_slots(ct.id, p_date) s
  where ct.sport_id = p_sport and ct.is_active
  order by ct.sort_order, ct.name, s.starts_at;
end $$;

-- Public catalogue: venue, sports, courts and the public subset of settings.
create or replace function public_catalog(p_slug text default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'venue', jsonb_build_object('id', v.id, 'slug', v.slug, 'name', v.name, 'tagline', v.tagline,
      'address', v.address, 'phone', v.phone, 'whatsapp_number', v.whatsapp_number,
      'map_url', v.map_url, 'instagram_url', v.instagram_url, 'timezone', v.timezone),
    'settings', (select jsonb_build_object(
        'booking_window_days', s->'booking_window_days', 'advance_percent', s->'advance_percent',
        'cancellation_policy', s->'cancellation_policy', 'allow_customer_cancel', s->'allow_customer_cancel',
        'hold_minutes', s->'hold_minutes', 'payment_mode', s->'payment_mode',
        'currency_symbol', s->'currency_symbol', 'theme', s->'theme', 'amenities', s->'amenities',
        'about', s->'about') from venue_settings(v.id) s),
    'sports', coalesce((select jsonb_agg(jsonb_build_object(
        'id', sp.id, 'name', sp.name, 'slug', sp.slug, 'description', sp.description,
        'slot_minutes', sp.slot_minutes, 'min_slots', sp.min_slots, 'max_slots', sp.max_slots,
        'from_price_paise', (select min(x) from (select pr.price_paise x from price_rules pr where pr.sport_id = sp.id and pr.is_active
                                                  union all select sp.default_price_paise where sp.default_price_paise > 0) q),
        'courts', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'surface', c.surface,
                   'format', c.format, 'indoor', c.indoor) order by c.sort_order, c.name)
                   from courts c where c.sport_id = sp.id and c.is_active), '[]'::jsonb))
        order by sp.sort_order, sp.name)
      from sports sp where sp.venue_id = v.id and sp.is_active), '[]'::jsonb))
  from venues v
  where p_slug is null or v.slug = p_slug
  order by v.created_at
  limit 1;
$$;

-- ---------------------------------------------------------------------------
-- Internals
-- ---------------------------------------------------------------------------
create or replace function log_booking_event(p_booking uuid, p_type text, p_from text, p_to text, p_actor text, p_payload jsonb default null)
returns void language sql as $$
  insert into booking_events (booking_id, type, from_status, to_status, actor, payload)
  values (p_booking, p_type, p_from, p_to, p_actor, p_payload);
$$;

create or replace function next_booking_ref(p_venue uuid) returns text language sql as $$
  select 'TU' || to_char(now() at time zone venue_tz(p_venue), 'YYMM') || '-' || lpad(nextval('booking_ref_seq')::text, 4, '0');
$$;

create or replace function upsert_customer(p_venue uuid, p_phone text, p_name text) returns uuid language plpgsql as $$
declare v_id uuid; v_phone text := normalize_phone(p_phone);
begin
  insert into customers (venue_id, phone, name) values (p_venue, v_phone, nullif(trim(p_name), ''))
  on conflict (venue_id, phone) do update set name = coalesce(nullif(trim(excluded.name), ''), customers.name)
  returning id into v_id;
  return v_id;
end $$;

-- Core booking creator used by the public site and staff. p_slots = [{"court_id": "...", "starts_at": "..."}]
create or replace function create_booking_internal(
  p_sport uuid, p_slots jsonb, p_name text, p_phone text, p_coupon text,
  p_source text, p_staff uuid, p_hold_minutes int, p_skip_lead boolean default false)
returns bookings language plpgsql as $$
declare
  sp record; v_set jsonb; v_tz text; v_customer uuid; v_slot jsonb; v_court uuid; v_start timestamptz; v_end timestamptz;
  v_price int; v_subtotal int := 0; v_n int; v_min timestamptz; v_max timestamptz; v_booking bookings;
  v_coupon coupons; v_discount int := 0; v_total int; v_due int; v_date date; v_ok boolean;
begin
  select * into sp from sports where id = p_sport and is_active;
  if not found then raise exception 'SPORT_NOT_FOUND'; end if;
  v_set := venue_settings(sp.venue_id);
  v_tz := venue_tz(sp.venue_id);
  v_n := jsonb_array_length(coalesce(p_slots, '[]'::jsonb));
  if v_n < sp.min_slots or v_n > sp.max_slots then
    raise exception 'SLOT_COUNT' using hint = format('Choose between %s and %s slots', sp.min_slots, sp.max_slots);
  end if;

  select c.blocked into v_ok from customers c where c.venue_id = sp.venue_id and c.phone = normalize_phone(p_phone);
  if coalesce(v_ok, false) and p_staff is null then raise exception 'CUSTOMER_BLOCKED' using hint = 'Please call the venue to book'; end if;
  v_customer := upsert_customer(sp.venue_id, p_phone, p_name);

  -- Validate every slot against the generated grid.
  for v_slot in select * from jsonb_array_elements(p_slots) loop
    v_court := (v_slot->>'court_id')::uuid;
    v_start := (v_slot->>'starts_at')::timestamptz;
    v_date := (v_start at time zone v_tz)::date;
    select s.ends_at into v_end from court_slots(v_court, v_date) s where s.starts_at = v_start;
    if v_end is null or not exists (select 1 from courts where id = v_court and sport_id = p_sport) then
      raise exception 'SLOT_INVALID' using hint = 'That time is not open for booking';
    end if;
    if not p_skip_lead and v_start < now() + make_interval(mins => (v_set->>'min_lead_minutes')::int) then
      raise exception 'SLOT_PAST' using hint = 'That slot has already started';
    end if;
    if p_staff is null and v_date > (now() at time zone v_tz)::date + (v_set->>'booking_window_days')::int then
      raise exception 'SLOT_TOO_FAR';
    end if;
    v_price := price_for_slot(v_court, v_start);
    v_subtotal := v_subtotal + v_price;
    v_min := least(v_min, v_start); v_max := greatest(v_max, v_end);
    v_min := coalesce(v_min, v_start); v_max := coalesce(v_max, v_end);
  end loop;

  -- Coupon
  if nullif(trim(p_coupon), '') is not null then
    select * into v_coupon from coupons
    where venue_id = sp.venue_id and upper(code) = upper(trim(p_coupon)) and is_active
      and (valid_from is null or valid_from <= now()) and (valid_to is null or valid_to >= now())
      and (sport_ids is null or p_sport = any (sport_ids));
    if not found then raise exception 'COUPON_INVALID' using hint = 'That code is not valid'; end if;
    if v_subtotal < v_coupon.min_amount_paise then raise exception 'COUPON_MIN_AMOUNT'; end if;
    if v_coupon.usage_limit is not null and (select count(*) from coupon_redemptions cr join bookings b on b.id = cr.booking_id
         where cr.coupon_id = v_coupon.id and b.status not in ('cancelled', 'expired')) >= v_coupon.usage_limit then
      raise exception 'COUPON_USED_UP';
    end if;
    if (select count(*) from coupon_redemptions cr join bookings b on b.id = cr.booking_id
        where cr.coupon_id = v_coupon.id and cr.customer_id = v_customer and b.status not in ('cancelled', 'expired')) >= v_coupon.per_customer_limit then
      raise exception 'COUPON_ALREADY_USED';
    end if;
    v_discount := case v_coupon.kind when 'percent' then (v_subtotal * least(v_coupon.value, 100)) / 100 else v_coupon.value end;
    if v_coupon.max_discount_paise is not null then v_discount := least(v_discount, v_coupon.max_discount_paise); end if;
    v_discount := least(v_discount, v_subtotal);
  end if;

  v_total := v_subtotal - v_discount;
  v_due := ceil(v_total * least(greatest((v_set->>'advance_percent')::numeric, 0), 100) / 100.0)::int;

  insert into bookings (venue_id, ref, customer_id, sport_id, source, status, starts_at, ends_at, hold_expires_at,
                        subtotal_paise, discount_paise, total_paise, amount_due_now_paise, coupon_id, created_by)
  values (sp.venue_id, next_booking_ref(sp.venue_id), v_customer, p_sport, p_source, 'held', v_min, v_max,
          now() + make_interval(mins => p_hold_minutes), v_subtotal, v_discount, v_total, v_due, v_coupon.id, p_staff)
  returning * into v_booking;

  begin
    insert into reservations (venue_id, court_id, booking_id, kind, during, price_paise, created_by)
    select sp.venue_id, (e->>'court_id')::uuid, v_booking.id, 'booking',
           tstzrange((e->>'starts_at')::timestamptz, (select s.ends_at from court_slots((e->>'court_id')::uuid, ((e->>'starts_at')::timestamptz at time zone v_tz)::date) s where s.starts_at = (e->>'starts_at')::timestamptz)),
           price_for_slot((e->>'court_id')::uuid, (e->>'starts_at')::timestamptz), p_staff
    from jsonb_array_elements(p_slots) e;
  exception when exclusion_violation or unique_violation then
    raise exception 'SLOT_TAKEN' using hint = 'Someone just booked one of these slots. Please pick another time.';
  end;

  if v_coupon.id is not null then
    insert into coupon_redemptions (coupon_id, customer_id, booking_id, discount_paise) values (v_coupon.id, v_customer, v_booking.id, v_discount);
  end if;

  perform log_booking_event(v_booking.id, 'created', null, 'held', coalesce(p_staff::text, 'customer'),
                            jsonb_build_object('source', p_source, 'slots', p_slots));
  return v_booking;
end $$;

-- Move a booking to a new status, keeping reservations and history consistent.
create or replace function set_booking_status(p_booking uuid, p_status text, p_actor text, p_reason text default null)
returns bookings language plpgsql as $$
declare b bookings; v_from text;
begin
  select * into b from bookings where id = p_booking for update;
  v_from := b.status;
  if v_from = p_status then return b; end if;
  update bookings set status = p_status,
    hold_expires_at = case when p_status = 'held' then hold_expires_at else null end,
    cancelled_at = case when p_status in ('cancelled') then now() else cancelled_at end,
    cancel_reason = case when p_status in ('cancelled') then p_reason else cancel_reason end
  where id = p_booking returning * into b;
  if p_status in ('cancelled', 'expired') then
    update reservations set active = false where booking_id = p_booking and active;
  end if;
  perform log_booking_event(p_booking, 'status', v_from, p_status, p_actor, case when p_reason is null then null else jsonb_build_object('reason', p_reason) end);
  return b;
end $$;

-- Record a captured payment (idempotent on provider_payment_id) and confirm the booking if enough is paid.
create or replace function apply_payment(
  p_booking uuid, p_method text, p_amount int, p_order_id text, p_payment_id text, p_raw jsonb, p_staff uuid, p_actor text)
returns jsonb language plpgsql as $$
declare b bookings; v_pay payments; v_reactivated boolean := true;
begin
  if p_payment_id is not null then
    select * into v_pay from payments where provider_payment_id = p_payment_id;
    if found then return jsonb_build_object('status', 'duplicate', 'booking_id', v_pay.booking_id); end if;
  end if;
  select * into b from bookings where id = p_booking for update;
  if not found then raise exception 'BOOKING_NOT_FOUND'; end if;

  -- Close a pending Razorpay order row if one exists, else insert.
  update payments set status = 'captured', provider_payment_id = p_payment_id, captured_at = now(), raw = p_raw, amount_paise = p_amount
  where booking_id = p_booking and provider_order_id = p_order_id and status = 'created' and p_order_id is not null
  returning * into v_pay;
  if v_pay.id is null then
    insert into payments (venue_id, booking_id, method, provider_order_id, provider_payment_id, amount_paise, status, captured_at, collected_by, raw)
    values (b.venue_id, p_booking, p_method, p_order_id, p_payment_id, p_amount, 'captured', now(), p_staff, p_raw)
    returning * into v_pay;
  end if;

  update bookings set paid_paise = paid_paise + p_amount where id = p_booking returning * into b;
  perform log_booking_event(p_booking, 'payment', b.status, b.status, p_actor, jsonb_build_object('amount_paise', p_amount, 'method', p_method));

  if b.status = 'expired' then
    -- Paid after the hold lapsed: take the slots back if still free, otherwise refund in full.
    begin
      update reservations set active = true where booking_id = p_booking;
    exception when exclusion_violation then
      v_reactivated := false;
    end;
    if not v_reactivated then
      insert into refunds (venue_id, booking_id, payment_id, amount_paise, reason, status, initiated_by)
      values (b.venue_id, p_booking, v_pay.id, p_amount, 'Paid after hold expired and slot was taken',
              case when p_method = 'simulated' then 'processed' when p_method = 'razorpay' then 'pending' else 'manual' end, 'system');
      update bookings set refunded_paise = refunded_paise + p_amount where id = p_booking;
      perform log_booking_event(p_booking, 'late_payment_refunded', 'expired', 'expired', 'system', null);
      return jsonb_build_object('status', 'refunded', 'booking_id', p_booking);
    end if;
    update bookings set status = 'held' where id = p_booking;
    b.status := 'held';
  end if;

  if b.status = 'held' and b.paid_paise >= b.amount_due_now_paise then
    b := set_booking_status(p_booking, 'confirmed', p_actor);
  end if;
  return jsonb_build_object('status', b.status, 'booking_id', p_booking, 'payment_id', v_pay.id);
end $$;

-- Refund owed under the cancellation policy (or forced percent).
create or replace function refund_due(p_booking uuid, p_mode text) returns int language plpgsql stable as $$
declare b bookings; v_hours numeric; v_pct int := 0; r jsonb;
begin
  select * into b from bookings where id = p_booking;
  if p_mode = 'full' then return greatest(b.paid_paise - b.refunded_paise, 0); end if;
  if p_mode = 'none' then return 0; end if;
  v_hours := extract(epoch from (b.starts_at - now())) / 3600.0;
  for r in select * from jsonb_array_elements(venue_settings(b.venue_id)->'cancellation_policy')
           order by (value->>'hours_before')::numeric desc loop
    if v_hours >= (r->>'hours_before')::numeric then v_pct := (r->>'refund_percent')::int; exit; end if;
  end loop;
  return greatest(least((b.paid_paise * v_pct) / 100, b.paid_paise - b.refunded_paise), 0);
end $$;

create or replace function cancel_booking_internal(p_booking uuid, p_actor text, p_reason text, p_refund_mode text)
returns jsonb language plpgsql as $$
declare b bookings; v_refund int; v_left int; p record; v_amt int;
begin
  select * into b from bookings where id = p_booking for update;
  if not found then raise exception 'BOOKING_NOT_FOUND'; end if;
  if b.status not in ('held', 'confirmed') then raise exception 'CANNOT_CANCEL' using hint = 'This booking can no longer be cancelled'; end if;
  v_refund := refund_due(p_booking, p_refund_mode);
  perform set_booking_status(p_booking, 'cancelled', p_actor, p_reason);
  -- Split the refund across captured payments, newest first.
  v_left := v_refund;
  for p in select * from payments where booking_id = p_booking and status = 'captured' order by captured_at desc loop
    exit when v_left <= 0;
    v_amt := least(v_left, p.amount_paise);
    insert into refunds (venue_id, booking_id, payment_id, amount_paise, reason, status, initiated_by)
    values (b.venue_id, p_booking, p.id, v_amt, p_reason,
            case p.method when 'razorpay' then 'pending' when 'simulated' then 'processed' else 'manual' end, p_actor);
    v_left := v_left - v_amt;
  end loop;
  update bookings set refunded_paise = refunded_paise + (v_refund - v_left) where id = p_booking;
  return jsonb_build_object('booking_id', p_booking, 'refund_paise', v_refund - v_left);
end $$;

-- ---------------------------------------------------------------------------
-- Public (customer) API — callable with the anon key
-- ---------------------------------------------------------------------------
create or replace function create_hold(p_sport uuid, p_slots jsonb, p_name text, p_phone text, p_coupon text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare b bookings; v_set jsonb;
begin
  if coalesce(trim(p_name), '') = '' then raise exception 'NAME_REQUIRED' using hint = 'Please enter your name'; end if;
  select venue_settings(venue_id) into v_set from sports where id = p_sport;
  b := create_booking_internal(p_sport, p_slots, p_name, p_phone, p_coupon, 'web', null, (v_set->>'hold_minutes')::int);
  if b.amount_due_now_paise = 0 then
    b := set_booking_status(b.id, 'confirmed', 'customer');
  end if;
  return jsonb_build_object('booking_id', b.id, 'ref', b.ref, 'token', b.access_token, 'status', b.status,
    'subtotal_paise', b.subtotal_paise, 'discount_paise', b.discount_paise, 'total_paise', b.total_paise,
    'amount_due_now_paise', b.amount_due_now_paise, 'hold_expires_at', b.hold_expires_at,
    'payment_mode', v_set->>'payment_mode');
end $$;

-- Price preview without holding anything.
create or replace function quote_slots(p_sport uuid, p_slots jsonb, p_coupon text default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_sub int := 0; e jsonb; v_c coupons; v_disc int := 0; v_venue uuid; v_set jsonb; v_total int;
begin
  select venue_id into v_venue from sports where id = p_sport;
  v_set := venue_settings(v_venue);
  for e in select * from jsonb_array_elements(p_slots) loop
    v_sub := v_sub + price_for_slot((e->>'court_id')::uuid, (e->>'starts_at')::timestamptz);
  end loop;
  if nullif(trim(p_coupon), '') is not null then
    select * into v_c from coupons where venue_id = v_venue and upper(code) = upper(trim(p_coupon)) and is_active
      and (valid_from is null or valid_from <= now()) and (valid_to is null or valid_to >= now())
      and (sport_ids is null or p_sport = any (sport_ids)) and v_sub >= min_amount_paise;
    if found then
      v_disc := case v_c.kind when 'percent' then (v_sub * least(v_c.value, 100)) / 100 else v_c.value end;
      if v_c.max_discount_paise is not null then v_disc := least(v_disc, v_c.max_discount_paise); end if;
      v_disc := least(v_disc, v_sub);
    end if;
  end if;
  v_total := v_sub - v_disc;
  return jsonb_build_object('subtotal_paise', v_sub, 'discount_paise', v_disc, 'total_paise', v_total,
    'coupon_valid', v_c.id is not null,
    'amount_due_now_paise', ceil(v_total * least(greatest((v_set->>'advance_percent')::numeric, 0), 100) / 100.0)::int);
end $$;

create or replace function booking_view(b bookings) returns jsonb language sql stable as $$
  select jsonb_build_object(
    'id', b.id, 'ref', b.ref, 'status', b.status, 'source', b.source,
    'starts_at', b.starts_at, 'ends_at', b.ends_at, 'hold_expires_at', b.hold_expires_at,
    'subtotal_paise', b.subtotal_paise, 'discount_paise', b.discount_paise, 'total_paise', b.total_paise,
    'amount_due_now_paise', b.amount_due_now_paise, 'paid_paise', b.paid_paise, 'refunded_paise', b.refunded_paise,
    'sport', (select name from sports where id = b.sport_id),
    'customer', (select jsonb_build_object('name', c.name, 'phone', c.phone) from customers c where c.id = b.customer_id),
    'slots', (select jsonb_agg(jsonb_build_object('court', ct.name, 'court_id', ct.id, 'starts_at', lower(r.during), 'ends_at', upper(r.during), 'price_paise', r.price_paise) order by lower(r.during), ct.name)
              from reservations r join courts ct on ct.id = r.court_id where r.booking_id = b.id),
    'can_cancel', b.status in ('held', 'confirmed') and b.starts_at > now() and coalesce((venue_settings(b.venue_id)->>'allow_customer_cancel')::boolean, true),
    'refund_if_cancelled_paise', case when b.status = 'confirmed' then refund_due(b.id, 'policy') else 0 end,
    'payment_mode', venue_settings(b.venue_id)->>'payment_mode',
    'venue', (select jsonb_build_object('name', v.name, 'address', v.address, 'phone', v.phone, 'map_url', v.map_url) from venues v where v.id = b.venue_id));
$$;

create or replace function get_booking(p_token text) returns jsonb
language sql stable security definer set search_path = public as $$
  select booking_view(b) from bookings b where b.access_token = p_token;
$$;

create or replace function cancel_my_booking(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  select * into b from bookings where access_token = p_token;
  if not found then raise exception 'BOOKING_NOT_FOUND'; end if;
  if not coalesce((venue_settings(b.venue_id)->>'allow_customer_cancel')::boolean, true) then
    raise exception 'CANCEL_DISABLED' using hint = 'Please call the venue to cancel';
  end if;
  if b.starts_at <= now() then raise exception 'CANNOT_CANCEL' using hint = 'This booking has already started'; end if;
  return cancel_booking_internal(b.id, 'customer', 'Cancelled by customer', 'policy');
end $$;

-- Demo mode only: pretend the customer paid online.
create or replace function simulate_payment(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare b bookings;
begin
  select * into b from bookings where access_token = p_token;
  if not found then raise exception 'BOOKING_NOT_FOUND'; end if;
  if venue_settings(b.venue_id)->>'payment_mode' <> 'simulated' then raise exception 'NOT_IN_DEMO_MODE'; end if;
  if b.status not in ('held', 'expired') then raise exception 'NOTHING_TO_PAY'; end if;
  return apply_payment(b.id, 'simulated', greatest(b.amount_due_now_paise - b.paid_paise, 1), null,
                       'sim_' || encode(extensions.gen_random_bytes(8), 'hex'), null, null, 'customer');
end $$;

-- ---------------------------------------------------------------------------
-- Scheduled maintenance
-- ---------------------------------------------------------------------------
create or replace function expire_holds() returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select id from bookings where status = 'held' and hold_expires_at < now() for update skip locked loop
    perform set_booking_status(r.id, 'expired', 'system', 'Payment not completed in time');
    n := n + 1;
  end loop;
  return n;
end $$;

create or replace function complete_past_bookings() returns int language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  for r in select id from bookings where status in ('confirmed', 'checked_in') and ends_at < now() for update skip locked loop
    perform set_booking_status(r.id, 'completed', 'system');
    n := n + 1;
  end loop;
  return n;
end $$;
