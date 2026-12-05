-- Third Umpire Business OS: row-level security and grants.
-- Customers never touch tables directly: they use the security-definer functions granted to anon below.
-- Staff read their venue's data; only owners (and managers for some tables) change configuration.

do $$
declare t text;
begin
  foreach t in array array['venues','sports','courts','opening_hours','closures','price_rules','coupons','customers','staff',
    'bookings','reservations','booking_events','coupon_redemptions','payments','refunds','message_templates','outbox',
    'webhook_events','audit_log'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon, authenticated', t);
  end loop;
end $$;

-- Read access for any active staff member of the venue.
do $$
declare t text;
begin
  foreach t in array array['venues','sports','courts','opening_hours','closures','price_rules','coupons','customers','staff',
    'bookings','reservations','booking_events','coupon_redemptions','payments','refunds','message_templates','outbox'] loop
    execute format('grant select on %I to authenticated', t);
    if t = 'venues' then
      execute format('create policy staff_read on %I for select to authenticated using (staff_rank(id) >= 1)', t);
    elsif t in ('booking_events') then
      execute format('create policy staff_read on %I for select to authenticated using (staff_rank((select venue_id from bookings b where b.id = booking_id)) >= 1)', t);
    elsif t in ('coupon_redemptions') then
      execute format('create policy staff_read on %I for select to authenticated using (staff_rank((select venue_id from coupons c where c.id = coupon_id)) >= 1)', t);
    else
      execute format('create policy staff_read on %I for select to authenticated using (staff_rank(venue_id) >= 1)', t);
    end if;
  end loop;
end $$;

grant select on audit_log to authenticated;
create policy owner_read on audit_log for select to authenticated using (staff_rank(venue_id) >= 3);

-- Owner-only configuration writes.
do $$
declare t text;
begin
  foreach t in array array['sports','courts','opening_hours','closures','price_rules','coupons','staff','message_templates'] loop
    execute format('grant insert, update, delete on %I to authenticated', t);
    execute format('create policy owner_write_ins on %I for insert to authenticated with check (staff_rank(venue_id) >= 3)', t);
    execute format('create policy owner_write_upd on %I for update to authenticated using (staff_rank(venue_id) >= 3) with check (staff_rank(venue_id) >= 3)', t);
    execute format('create policy owner_write_del on %I for delete to authenticated using (staff_rank(venue_id) >= 3)', t);
  end loop;
end $$;

-- Managers may add closures too.
create policy manager_closures on closures for insert to authenticated with check (staff_rank(venue_id) >= 2);

grant update (name, tagline, address, phone, whatsapp_number, map_url, instagram_url, gstin, settings) on venues to authenticated;
create policy owner_update on venues for update to authenticated using (staff_rank(id) >= 3) with check (staff_rank(id) >= 3);

-- Customer notes/tags/blocking by managers and owners.
grant update (name, email, tags, notes, blocked, whatsapp_opt_in, marketing_opt_in) on customers to authenticated;
create policy manager_update on customers for update to authenticated using (staff_rank(venue_id) >= 2) with check (staff_rank(venue_id) >= 2);

-- Function grants.
revoke execute on all functions in schema public from public, anon, authenticated;

grant execute on function public_catalog(text), get_availability(uuid, date), quote_slots(uuid, jsonb, text),
  create_hold(uuid, jsonb, text, text, text), get_booking(text), cancel_my_booking(text), simulate_payment(text)
  to anon, authenticated;

grant execute on function claim_staff(), staff_create_booking(uuid, jsonb, text, text, text, text, int, text, text),
  staff_record_payment(uuid, text, int), staff_set_status(uuid, text), staff_cancel_booking(uuid, text, text),
  staff_block(uuid[], timestamptz, timestamptz, text, text), staff_unblock(uuid),
  staff_rain_out(uuid[], timestamptz, timestamptz, text), staff_schedule(uuid, timestamptz, timestamptz),
  staff_dashboard(uuid, date, date), staff_rank(uuid)
  to authenticated;

-- Helper functions used inside RLS policies must be callable by the querying role.
grant execute on function staff_rank(uuid) to anon;
