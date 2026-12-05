# Deploying Third Umpire OS (free tier)

Cost at launch: **₹0/month**. Supabase Free + Cloudflare Pages Free. Razorpay charges only per transaction; WhatsApp Cloud API is free on Meta's test number.

## 1. Accounts (one-time, sign in with your own email)
1. **Supabase** → supabase.com → New project. Region: **Mumbai (ap-south-1)**. Save the database password in your password manager. Copy the *Project ref* (Settings → General).
2. **Cloudflare** → dash.cloudflare.com → sign up. Nothing else to click; the script creates the Pages project.
3. *(Optional now)* **Razorpay** → dashboard.razorpay.com, switch to **Test mode**, Settings → API keys → generate.
4. *(Optional now)* **Meta WhatsApp** → developers.facebook.com → Create app → WhatsApp. Use the free test number, add up to 5 recipient phones, copy the temporary token and the phone number ID.

## 2. Configure
```bash
cp .env.example .env.deploy     # git-ignored; never commit it
```
Fill `SUPABASE_PROJECT_REF` and `OWNER_EMAIL`. Leave Razorpay/WhatsApp empty to launch in demo mode (bookings confirm with a simulated payment; messages are recorded but not sent).

## 3. Deploy
```bash
node scripts/deploy.mjs
```
The first run opens browser sign-ins for Supabase and Cloudflare and asks for the database password once. It then:
1. pushes the database (migrations + seed),
2. sets function secrets and deploys the three edge functions,
3. registers the every-minute scheduler and the 11 PM owner summary,
4. builds and deploys the site to `https://<PAGES_PROJECT>.pages.dev`,
5. sets the auth redirect URLs,
6. creates the owner login and opens a one-time *Set your password* page.

Re-run any part later: `node scripts/deploy.mjs db`, `functions`, `web`, or `owner`.

## 4. Turn on real payments (Razorpay)
1. Add `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and a long random `RAZORPAY_WEBHOOK_SECRET` to `.env.deploy`.
2. `node scripts/deploy.mjs functions owner` (also switches the venue to Razorpay mode).
3. Razorpay → Settings → Webhooks → Add: URL printed by the script, same secret, events `payment.captured`, `order.paid`, `payment.failed`, `refund.processed`, `refund.failed`.
4. Test with Razorpay's test cards / UPI `success@razorpay`. Going live = swap to live keys after KYC.

## 5. Turn on WhatsApp
1. Add `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_NUMBER_ID`, then `node scripts/deploy.mjs functions`.
2. On the test number, free-form text only reaches recipients who messaged the number in the last 24 h. For production, create Utility templates in Meta that match the texts in Owner app → Settings → WhatsApp messages, and put each template's name in the *Meta template name* field. Variables are sent in the order they appear in the text.

## Demo data
`supabase/demo-data.sql` adds two weeks of realistic bookings for showing the dashboard. Remove with `delete from bookings where notes = 'demo';` (SQL editor).
