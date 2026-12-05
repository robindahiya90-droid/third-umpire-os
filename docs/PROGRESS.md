# Progress log

## Status (5 Dec 2026)
Phase 1 is **live in demo mode** at https://third-umpire-os.pages.dev (owner app: /admin). Supabase project in Mumbai (free), Cloudflare Pages (free). Payments run in simulated mode until Razorpay is connected.

## Completed
**Booking engine**
- Sports, courts, opening hours, closures and time-based pricing, all owner-editable.
- 30-minute slots, min/max duration per sport, booking window, lead time.
- 10-minute payment holds that expire automatically; slot-level lock in Postgres (exclusion constraint), proven by a 10-way race test.
- Promo codes (percent/flat, cap, per-customer limit, expiry), partial advance payments, cancellation policy tiers with automatic refund amounts.

**Customer site**
- Premium dark design (graphite + volt), installable as an app on phones.
- Home with live next-free-slots, sport pages, date strip, slot grid with contiguous selection, checkout with live quote and coupon, booking page with countdown, ticket, calendar, directions, share and self-cancel.

**Payments**
- Razorpay orders, checkout, signed webhooks (deduplicated), late-payment safety (auto-refund if the slot was lost), automated refunds on cancellation.
- Demo payment mode for showing the product without a Razorpay account.

**WhatsApp automation**
- Outbox with retries; messages for confirmation, reminder (2 h before), cancellation, refund, review request (1 h after), owner alerts and an 11 PM owner daily summary.
- All texts editable in Settings with live preview; supports approved Meta templates.

**Owner app** (`/admin`)
- Today: per-court timeline, walk-in bookings (cash/UPI/pay-later/pay link), check-in, take payment, no-show, cancel with refund choice, block time, rain-out.
- Insights: revenue, bookings, occupancy, busiest hours, payment and source mix.
- Customers: history, spend, notes, block list.
- Settings: venue, sports & courts, hours, pricing rules, booking rules, promo codes, WhatsApp messages, staff roles (owner/manager/front desk).

**Ops**
- One-command deploy script, scheduler (pg_cron → dispatch every minute), row-level security on every table, audit log.

## Outstanding dependencies (from Robin)
- [x] Supabase account + project (Mumbai region)
- [x] Cloudflare account
- [ ] Owner login email
- [ ] Razorpay account (test keys now, KYC for live)
- [ ] Meta developer app with WhatsApp test number; later a verified business number
- [ ] Venue photos and Google review link (optional, for polish)

## Known issues / limits
- Deploy script pins Supabase CLI v2 (v3 cannot prompt for login when launched by another program) and Wrangler v4.
- During the first deploy a newer Wrangler published the app's source folder (code only, no secrets) to a temporary workers.dev address for about 2 minutes; that Worker was deleted and confirmed gone.
- Edge functions are type-checked by reading only; they run for the first time at deploy (no Deno locally). Will be smoke-tested right after deploy.
- Staff self-sign-up is open with email confirmation off (free tier has no email sending). The owner account is pre-created, but a staff email added in Settings should sign up promptly. Fix when upgrading: custom SMTP + confirmations on.
- WhatsApp test number only delivers to 5 registered phones, and free-form texts only inside a 24 h window; production needs approved templates.
- District.in bookings are not synced automatically; staff add them as blocks.
- Supabase Free pauses a project after 7 days with no traffic; the every-minute scheduler calls the API, which should count as activity (to confirm after deploy).
