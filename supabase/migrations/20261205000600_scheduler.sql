-- Scheduler: pg_cron calls the dispatch edge function every minute (via pg_net),
-- and queues the owner's daily summary at 11 PM IST.
-- The project URL and dispatch secret are not known at migration time, so the
-- dispatch function registers the jobs itself (POST /functions/v1/dispatch?task=setup),
-- which scripts/deploy.sh does once after deploying.
do $$ begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
  end if;
  if exists (select 1 from pg_available_extensions where name = 'pg_net') then
    create extension if not exists pg_net with schema extensions;
  end if;
end $$;

create or replace function setup_scheduler(p_dispatch_url text, p_secret text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from pg_extension where extname = 'pg_cron')
     or not exists (select 1 from pg_extension where extname = 'pg_net') then
    return jsonb_build_object('ok', false, 'error', 'pg_cron/pg_net not available');
  end if;
  execute format($f$select cron.schedule('tu-dispatch', '* * * * *', %L)$f$,
    format($j$select net.http_post(url := %L, headers := jsonb_build_object('Authorization', %L, 'Content-Type', 'application/json'), body := '{}'::jsonb, timeout_milliseconds := 20000)$j$,
           p_dispatch_url, 'Bearer ' || p_secret));
  -- 17:30 UTC = 11:00 PM IST
  execute $f$select cron.schedule('tu-daily-summary', '30 17 * * *', 'select public.queue_daily_summary()')$f$;
  return jsonb_build_object('ok', true);
end $$;

revoke execute on function setup_scheduler(text, text) from public, anon, authenticated;
grant execute on function setup_scheduler(text, text) to service_role;
