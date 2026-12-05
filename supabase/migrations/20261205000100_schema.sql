-- Third Umpire Business OS: core schema
-- Money is integer paise. Times are timestamptz (UTC); the venue timezone is Asia/Kolkata.

create extension if not exists btree_gist;
create schema if not exists extensions;
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------------------
-- Venue and configuration
-- ---------------------------------------------------------------------------
create table venues (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  tagline text,
  address text,
  phone text,
  whatsapp_number text,
  map_url text,
  instagram_url text,
  gstin text,
  timezone text not null default 'Asia/Kolkata',
  -- Every owner-editable rule lives here (see docs/settings.md for keys and defaults).
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table sports (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references venues(id) on delete cascade,
  name text not null,
  slug text not null,
  description text,
  sort_order int not null default 0,
  slot_minutes int not null default 30 check (slot_minutes between 15 and 240),
  min_slots int not null default 1 check (min_slots >= 1),
  max_slots int not null default 8 check (max_slots >= min_slots),
  default_price_paise int not null default 0 check (default_price_paise >= 0),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (venue_id, slug)
);

create table courts (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references venues(id) on delete cascade,
  sport_id uuid not null references sports(id) on delete cascade,
  name text not null,
  surface text,
  format text,
  indoor boolean not null default false,
  sort_order int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Opening hours per weekday (0 = Sunday ... 6 = Saturday), optionally per court.
create table opening_hours (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references venues(id) on delete cascade,
  court_id uuid references courts(id) on delete cascade,
  weekday int not null check (weekday between 0 and 6),
  opens_at time not null,
  closes_at time not null, -- '24:00' allowed for midnight
  check (closes_at > opens_at)
);
create index on opening_hours (venue_id, weekday);

create table closures (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references venues(id) on delete cascade,
  date date not null,
  reason text,
  unique (venue_id, date)
);

-- ---------------------------------------------------------------------------
-- Pricing
-- ---------------------------------------------------------------------------
create table price_rules (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references venues(id) on delete cascade,
  sport_id uuid not null references sports(id) on delete cascade,
  court_id uuid references courts(id) on delete cascade,
  label text not null default 'Standard',
  weekdays int[] not null default '{0,1,2,3,4,5,6}',
  start_time time not null default '00:00',
  end_time time not null default '24:00',
  date_from date,
  date_to date,
  price_paise int not null check (price_paise >= 0), -- per slot
  priority int not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_time > start_time)
);
create index on price_rules (sport_id) where is_active;

create table coupons (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references venues(id) on delete cascade,
  code text not null,
  kind text not null check (kind in ('percent', 'flat')),
  value int not null check (value > 0), -- percent (1-100) or paise
  max_discount_paise int,
  min_amount_paise int not null default 0,
  valid_from timestamptz,
  valid_to timestamptz,
  usage_limit int,
  per_customer_limit int not null default 1,
  sport_ids uuid[],
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (venue_id, code)
);

-- ---------------------------------------------------------------------------
-- People
-- ---------------------------------------------------------------------------
create table customers (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references venues(id) on delete cascade,
  phone text not null, -- E.164 without plus, e.g. 919812800143
  name text,
  email text,
  language text not null default 'en',
  whatsapp_opt_in boolean not null default true,
  marketing_opt_in boolean not null default false,
  tags text[] not null default '{}',
  notes text,
  no_show_count int not null default 0,
  total_spend_paise bigint not null default 0,
  booking_count int not null default 0,
  last_booking_at timestamptz,
  blocked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (venue_id, phone)
);

create table staff (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references venues(id) on delete cascade,
  user_id uuid unique, -- auth.users.id once they sign in
  email text not null,
  name text not null,
  phone text,
  role text not null check (role in ('owner', 'manager', 'front_desk')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (venue_id, email)
);

-- ---------------------------------------------------------------------------
-- Bookings
-- ---------------------------------------------------------------------------
create sequence booking_ref_seq;

create table bookings (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references venues(id) on delete cascade,
  ref text not null unique,
  access_token text not null unique default encode(extensions.gen_random_bytes(18), 'hex'),
  customer_id uuid not null references customers(id),
  sport_id uuid not null references sports(id),
  source text not null check (source in ('web', 'owner_app', 'walk_in', 'phone', 'district', 'recurring')),
  status text not null check (status in ('held', 'confirmed', 'checked_in', 'completed', 'cancelled', 'no_show', 'expired')),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  hold_expires_at timestamptz,
  subtotal_paise int not null default 0,
  discount_paise int not null default 0,
  total_paise int not null default 0,
  amount_due_now_paise int not null default 0, -- online amount required to confirm
  paid_paise int not null default 0,
  refunded_paise int not null default 0,
  coupon_id uuid references coupons(id),
  notes text,
  cancelled_at timestamptz,
  cancel_reason text,
  reminder_sent_at timestamptz,
  review_request_sent_at timestamptz,
  created_by uuid references staff(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on bookings (venue_id, starts_at);
create index on bookings (customer_id);
create index on bookings (status, hold_expires_at) where status = 'held';

-- Every occupied stretch of a court: booking slots AND blocks (maintenance,
-- District.in, tournaments). One exclusion constraint makes double-booking impossible.
create table reservations (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references venues(id) on delete cascade,
  court_id uuid not null references courts(id) on delete cascade,
  booking_id uuid references bookings(id) on delete cascade,
  kind text not null check (kind in ('booking', 'block')),
  block_reason text check (block_reason in ('maintenance', 'district', 'tournament', 'rain', 'private', 'other')),
  note text,
  during tstzrange not null,
  price_paise int not null default 0,
  active boolean not null default true,
  created_by uuid references staff(id),
  created_at timestamptz not null default now(),
  check ((kind = 'booking') = (booking_id is not null)),
  check (kind = 'booking' or block_reason is not null),
  constraint no_double_booking exclude using gist (court_id with =, during with &&) where (active)
);
create index on reservations (venue_id, lower(during));

create table booking_events (
  id bigserial primary key,
  booking_id uuid not null references bookings(id) on delete cascade,
  type text not null,
  from_status text,
  to_status text,
  actor text,
  payload jsonb,
  created_at timestamptz not null default now()
);
create index on booking_events (booking_id);

create table coupon_redemptions (
  id uuid primary key default gen_random_uuid(),
  coupon_id uuid not null references coupons(id),
  customer_id uuid not null references customers(id),
  booking_id uuid not null references bookings(id) on delete cascade,
  discount_paise int not null,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Money
-- ---------------------------------------------------------------------------
create table payments (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references venues(id) on delete cascade,
  booking_id uuid not null references bookings(id) on delete cascade,
  method text not null check (method in ('razorpay', 'cash', 'upi_counter', 'simulated', 'wallet')),
  provider_order_id text,
  provider_payment_id text unique,
  amount_paise int not null check (amount_paise > 0),
  status text not null check (status in ('created', 'captured', 'failed')),
  captured_at timestamptz,
  collected_by uuid references staff(id),
  raw jsonb,
  created_at timestamptz not null default now()
);
create index on payments (booking_id);
create unique index on payments (provider_order_id) where provider_order_id is not null and status = 'created';

create table refunds (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references venues(id) on delete cascade,
  booking_id uuid not null references bookings(id) on delete cascade,
  payment_id uuid references payments(id),
  amount_paise int not null check (amount_paise > 0),
  reason text,
  status text not null default 'pending' check (status in ('pending', 'processing', 'processed', 'failed', 'manual')),
  provider_refund_id text unique,
  error text,
  initiated_by text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Messaging, automation, audit
-- ---------------------------------------------------------------------------
create table message_templates (
  id uuid primary key default gen_random_uuid(),
  venue_id uuid not null references venues(id) on delete cascade,
  event text not null,
  channel text not null default 'whatsapp' check (channel in ('whatsapp', 'sms')),
  language text not null default 'en',
  meta_template_name text, -- approved WhatsApp template; null = free-form text (inside 24h window / test)
  body text not null,      -- {{name}} style placeholders
  is_active boolean not null default true,
  updated_at timestamptz not null default now(),
  unique (venue_id, event, channel, language)
);

create table outbox (
  id bigserial primary key,
  venue_id uuid not null references venues(id) on delete cascade,
  event text not null,
  channel text not null default 'whatsapp',
  recipient text not null,
  booking_id uuid references bookings(id) on delete set null,
  body text not null,
  template_name text,
  template_params jsonb,
  status text not null default 'pending' check (status in ('pending', 'sending', 'sent', 'failed', 'skipped')),
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  provider_message_id text,
  error text,
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index on outbox (status, next_attempt_at) where status in ('pending', 'failed');

create table webhook_events (
  id bigserial primary key,
  provider text not null,
  event_id text not null,
  payload jsonb not null,
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (provider, event_id)
);

create table audit_log (
  id bigserial primary key,
  venue_id uuid,
  actor uuid,
  table_name text not null,
  row_id text,
  action text not null,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index on audit_log (venue_id, created_at desc);

-- updated_at maintenance
create or replace function touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

do $$
declare t text;
begin
  foreach t in array array['venues','sports','courts','price_rules','customers','bookings','refunds','message_templates'] loop
    execute format('create trigger %I_touch before update on %I for each row execute function touch_updated_at()', t, t);
  end loop;
end $$;
