-- Third Umpire, Panipat: starting data. Everything here is editable later in the owner app.
-- Prices observed on District.in in Dec 2026: box cricket Rs 550 / 30 min, pickleball Rs 300 / 30 min per court.

insert into venues (id, slug, name, tagline, address, phone, whatsapp_number, map_url, instagram_url, settings)
values ('00000000-0000-4000-8000-000000000001', 'third-umpire', 'Third Umpire',
  'Panipat''s all-weather arena for box cricket and pickleball',
  'Sector 40, Baberpur Mandi, Panipat, Haryana 132104',
  '+91 98128 00143', '919812800143',
  'https://www.google.com/maps/search/?api=1&query=Third+Umpire+Sector+40+Panipat',
  'https://www.instagram.com/its_thirdumpire/',
  jsonb_build_object(
    'about', 'Floodlit box cricket turf and pickleball courts in Sector 40, Panipat. Free equipment, parking, washrooms and changing room.',
    'amenities', jsonb_build_array('Floodlights', 'Parking', 'Free equipment', 'Washrooms', 'Changing room', 'Drinking water', 'Beverages'),
    'owner_alert_phones', jsonb_build_array(),
    'payment_mode', 'simulated'))
on conflict (id) do nothing;

insert into sports (id, venue_id, name, slug, description, sort_order, slot_minutes, min_slots, max_slots, default_price_paise) values
 ('00000000-0000-4000-8000-000000000101', '00000000-0000-4000-8000-000000000001', 'Box Cricket', 'box-cricket',
  'Outdoor artificial-grass turf, 8 vs 8, floodlit.', 1, 30, 2, 12, 55000),
 ('00000000-0000-4000-8000-000000000102', '00000000-0000-4000-8000-000000000001', 'Pickleball', 'pickleball',
  'Two outdoor synthetic courts. Paddles and balls provided.', 2, 30, 1, 8, 30000)
on conflict (id) do nothing;

insert into courts (id, venue_id, sport_id, name, surface, format, sort_order) values
 ('00000000-0000-4000-8000-000000000201', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'Turf 1', 'Artificial grass', '8 vs 8', 1),
 ('00000000-0000-4000-8000-000000000202', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000102', 'Court 1', 'Synthetic', 'Doubles', 1),
 ('00000000-0000-4000-8000-000000000203', '00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000102', 'Court 2', 'Synthetic', 'Doubles', 2)
on conflict (id) do nothing;

insert into opening_hours (venue_id, weekday, opens_at, closes_at)
select '00000000-0000-4000-8000-000000000001', d, '05:00', '24:00' from generate_series(0, 6) d
where not exists (select 1 from opening_hours where venue_id = '00000000-0000-4000-8000-000000000001');

insert into price_rules (venue_id, sport_id, label, price_paise, priority) values
 ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000101', 'Standard', 55000, 0),
 ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000102', 'Standard', 30000, 0)
on conflict do nothing;

insert into coupons (venue_id, code, kind, value, max_discount_paise, per_customer_limit) values
 ('00000000-0000-4000-8000-000000000001', 'FIRSTPLAY', 'percent', 10, 20000, 1)
on conflict do nothing;

-- WhatsApp message wording. meta_template_name is filled in once each template is approved by Meta;
-- until then messages go as plain text (works inside the 24-hour window and on the test number).
insert into message_templates (venue_id, event, body) values
 ('00000000-0000-4000-8000-000000000001', 'booking_confirmed',
  E'Hi {{name}}, your booking at {{venue}} is confirmed. ✅\n\n{{sport}}, {{courts}}\n{{date}}, {{time}}\nBooking {{ref}}\nPaid {{paid}} of {{total}}. Balance due at venue: {{due}}\n\nDirections: {{map_url}}\nManage or cancel: {{link}}'),
 ('00000000-0000-4000-8000-000000000001', 'payment_request',
  E'Hi {{name}}, {{venue}} has held {{sport}} for you on {{date}}, {{time}}.\nPay {{amount_due_now}} to confirm: {{link}}\nBooking {{ref}}'),
 ('00000000-0000-4000-8000-000000000001', 'reminder',
  E'Reminder: {{sport}} at {{venue}} today, {{time}} on {{courts}}. ⏰\nBalance due: {{due}}\nDirections: {{map_url}}\nBooking {{ref}}'),
 ('00000000-0000-4000-8000-000000000001', 'booking_cancelled',
  E'Hi {{name}}, booking {{ref}} for {{sport}} on {{date}}, {{time}} has been cancelled.\nRefund: {{refund}}. Refunds reach your account in 5 to 7 working days.\nBook again: {{link}}'),
 ('00000000-0000-4000-8000-000000000001', 'refund_processed',
  E'Hi {{name}}, your refund of {{refund}} for booking {{ref}} has been processed by {{venue}}.'),
 ('00000000-0000-4000-8000-000000000001', 'review_request',
  E'Thanks for playing at {{venue}}, {{name}}! 🏏 If you enjoyed it, a quick Google review helps us a lot: {{review_url}}'),
 ('00000000-0000-4000-8000-000000000001', 'owner_new_booking',
  E'New booking {{ref}} ({{source}})\n{{name}}, +{{customer_phone}}\n{{sport}}, {{courts}}\n{{date}}, {{time}}\nPaid {{paid}} of {{total}}'),
 ('00000000-0000-4000-8000-000000000001', 'owner_cancellation',
  E'Cancelled {{ref}}: {{name}}, {{sport}} {{date}}, {{time}}. Refund {{refund}}.'),
 ('00000000-0000-4000-8000-000000000001', 'owner_daily_summary',
  E'{{venue}} day summary, {{date}}\nBookings played: {{bookings}}\nCollected: {{collected}} (online {{online}}, counter {{counter}})\nCancellations: {{cancelled}}\nDues outstanding: {{dues}}\nBooked for tomorrow: {{tomorrow}}')
on conflict do nothing;
