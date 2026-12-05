# Third Umpire OS

Booking, payments, WhatsApp automation and an owner app for **Third Umpire**, the box cricket and pickleball arena in Sector 40, Panipat.

| Part | What it is |
|---|---|
| `web/` | Customer site (`/`, `/book/:sport`, `/b/:token`) and owner app (`/admin`). Vite + React + Tailwind, installable PWA. Hosted on Cloudflare Pages (free). |
| `supabase/migrations/` | Postgres schema, booking engine, staff actions, messaging and security. All business rules run in the database, so double-booking is impossible even under load. |
| `supabase/functions/` | Edge functions: `razorpay-order`, `razorpay-webhook`, `dispatch` (WhatsApp outbox, hold expiry, refunds; runs every minute from pg_cron). |
| `supabase/seed.sql` | Venue, sports, courts, hours, prices, promo code and WhatsApp templates. Everything is editable later in **Owner app → Settings**. |
| `tests/` | Database tests, a concurrency (race) test, and browser end-to-end flows. |
| `docs/` | `DEPLOY.md` (how to go live), `PROGRESS.md` (progress log, dependencies, known issues). |

## Run locally

```bash
sudo pg_ctlcluster 16 main start          # or any local Postgres 16
bash tests/db/run.sh                      # fresh test DB + all database tests
bash tests/db/race.sh                     # 10 simultaneous holds, exactly 1 wins
# dev app with a local API that mimics Supabase:
createdb tu_dev && for f in tests/db/00_supabase_stub.sql supabase/migrations/*.sql supabase/seed.sql supabase/demo-data.sql; do psql -q tu_dev -f $f; done
node web/dev/local-api.mjs &              # port 54321
cd web && npm i && npm run dev            # http://localhost:5173
```

## Deploy

See [docs/DEPLOY.md](docs/DEPLOY.md). In short: fill `.env.deploy`, then `node scripts/deploy.mjs`.
