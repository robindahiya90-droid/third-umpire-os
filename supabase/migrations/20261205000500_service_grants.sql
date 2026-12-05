-- Functions the Edge Functions call with the service role key.
grant execute on function apply_payment(uuid, text, int, text, text, jsonb, uuid, text), expire_holds(), complete_past_bookings(),
  queue_scheduled_messages(), claim_outbox(int), complete_outbox(bigint, boolean, text, text), queue_daily_summary(uuid)
  to service_role;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;
