-- Optional demo data: realistic bookings over the past 2 weeks and the next 3 days,
-- so the owner app has something to show. Safe to run more than once (it skips taken slots).
-- Remove before going live with:  delete from bookings where notes = 'demo';
do $$
declare
  names text[] := array['Rohit Sharma','Aman Verma','Karan Malik','Priya Singh','Vikas Yadav','Neha Gupta','Sahil Kumar','Ankit Rana','Deepak Jangra','Simran Kaur','Mohit Saini','Rahul Dhull'];
  cricket uuid := '00000000-0000-4000-8000-000000000101';
  pickle uuid := '00000000-0000-4000-8000-000000000102';
  turf uuid := '00000000-0000-4000-8000-000000000201';
  c1 uuid := '00000000-0000-4000-8000-000000000202';
  c2 uuid := '00000000-0000-4000-8000-000000000203';
  d date; h int; n int; i int := 0; b bookings; v_court uuid; v_sport uuid; v_start timestamptz; v_slots jsonb; src text; pay text;
begin
  perform setseed(0.42);
  for d in select generate_series((now() at time zone 'Asia/Kolkata')::date - 14, (now() at time zone 'Asia/Kolkata')::date + 3, interval '1 day')::date loop
    foreach h in array array[6, 7, 16, 17, 18, 19, 20, 21, 22] loop
      for v_court in select unnest(array[turf, c1, c2]) loop
        -- Evenings and weekends fill up more.
        continue when random() > (case when h >= 18 then 0.75 else 0.35 end) + (case when extract(dow from d) in (0, 6) then 0.15 else 0 end);
        v_sport := case when v_court = turf then cricket else pickle end;
        n := case when v_court = turf then 2 else 2 end;
        v_start := (d + make_time(h, 0, 0)) at time zone 'Asia/Kolkata';
        v_slots := (select jsonb_agg(jsonb_build_object('court_id', v_court, 'starts_at', v_start + make_interval(mins => 30 * k))) from generate_series(0, n - 1) k);
        i := i + 1;
        src := (array['web','web','web','walk_in','phone'])[1 + floor(random() * 5)::int];
        begin
          b := create_booking_internal(v_sport, v_slots, names[1 + (i % array_length(names, 1))], '98' || lpad((10000000 + (i * 7919) % 89999999)::text, 8, '0'),
                                       null, src, null, 10, true);
        exception when others then continue;
        end;
        update bookings set notes = 'demo', created_at = v_start - interval '2 days' where id = b.id;
        pay := case when src = 'web' then 'simulated' when random() < 0.6 then 'cash' else 'upi_counter' end;
        perform apply_payment(b.id, pay, b.total_paise, null, case when pay = 'simulated' then 'demo_' || b.id else null end, null, null, 'demo');
        update payments set captured_at = v_start - interval '1 day' where booking_id = b.id;
        if v_start + interval '1 hour' < now() then
          perform set_booking_status(b.id, case when random() < 0.04 then 'no_show' else 'completed' end, 'demo');
        end if;
      end loop;
    end loop;
  end loop;
  update outbox set status = 'skipped' where status = 'pending' and booking_id in (select id from bookings where notes = 'demo');
end $$;
