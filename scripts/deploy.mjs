#!/usr/bin/env node
// One-command deploy of Third Umpire OS to the free tiers:
//   Supabase (database, auth, edge functions, cron) + Cloudflare Pages (web app).
//
// Prereqs: Node 20+, a Supabase project, a Cloudflare account.
// Run from the repo root:   node scripts/deploy.mjs
// It reads settings from .env.deploy (see .env.example). The first run opens
// browser sign-ins for Supabase and Cloudflare; no keys are ever printed.
//
// Steps: link project -> push migrations + seed -> set function secrets ->
// deploy functions -> register cron -> build web -> deploy Pages ->
// push auth config -> create the owner login and open a set-password link.

import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { randomBytes } from 'node:crypto'
import { platform } from 'node:os'

const root = fileURLToPath(new URL('..', import.meta.url))
process.chdir(root)

const env = {}
for (const f of ['.env.deploy']) {
  if (!existsSync(f)) continue
  for (const line of readFileSync(f, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*([^#]*?)\s*(#.*)?$/)
    if (m && m[2]) env[m[1]] = m[2].replace(/^["']|["']$/g, '')
  }
}
const get = (k, d = '') => process.env[k] || env[k] || d
const REF = get('SUPABASE_PROJECT_REF')
const PAGES = get('PAGES_PROJECT', 'third-umpire-os')
const OWNER_EMAIL = get('OWNER_EMAIL').toLowerCase()
const OWNER_NAME = get('OWNER_NAME', 'Owner')
const only = process.argv.slice(2) // optional: run selected steps, e.g. `web`
if (!REF) { console.error('Set SUPABASE_PROJECT_REF in .env.deploy (see .env.example).'); process.exit(1) }

const API = `https://${REF}.supabase.co`
const SITE = `https://${PAGES}.pages.dev`
const want = (s) => only.length === 0 || only.includes(s)
const step = (s) => console.log(`\n\x1b[1;38;2;212;255;58m▸ ${s}\x1b[0m`)
const sh = (cmd, opts = {}) => {
  const r = spawnSync(cmd, { shell: true, stdio: opts.capture ? ['inherit', 'pipe', 'inherit'] : 'inherit', encoding: 'utf8', env: { ...process.env, ...(opts.env || {}) } })
  if (r.status !== 0 && !opts.allowFail) { console.error(`\nFailed: ${cmd.replace(/=[^ ]+/g, '=***')}`); process.exit(r.status || 1) }
  return r.stdout || ''
}
const supa = (args, opts) => sh(`npx -y supabase@latest ${args}`, opts)

// ---------------------------------------------------------------- Supabase
if (want('db') || want('functions') || want('owner') || want('web')) {
  step('Supabase sign-in and link')
  if (sh('npx -y supabase@latest projects list', { capture: true, allowFail: true }).trim() === '') supa('login')
  supa(`link --project-ref ${REF}`)
}

if (want('db')) {
  step('Database: migrations + seed')
  supa('db push --include-seed --yes')
}

let keys
function apiKeys() {
  if (keys) return keys
  const out = supa(`projects api-keys --project-ref ${REF} -o json`, { capture: true })
  const list = JSON.parse(out)
  const pick = (...names) => list.find((k) => names.includes(k.name) || names.includes(k.type))?.api_key
  keys = { anon: pick('anon', 'publishable'), service: pick('service_role') }
  if (!keys.anon || !keys.service) { console.error('Could not read API keys from Supabase CLI.'); process.exit(1) }
  return keys
}

if (want('functions')) {
  step('Edge functions: secrets + deploy')
  const secretsFile = 'supabase/.temp/fn-secrets.env'
  let dispatch = get('DISPATCH_SECRET')
  if (!dispatch && existsSync('.env.deploy')) {
    dispatch = randomBytes(24).toString('hex')
    writeFileSync('.env.deploy', readFileSync('.env.deploy', 'utf8').replace(/\n?$/, `\nDISPATCH_SECRET=${dispatch}\n`))
  }
  dispatch ||= randomBytes(24).toString('hex')
  const secrets = { DISPATCH_SECRET: dispatch }
  for (const k of ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET', 'WHATSAPP_TOKEN', 'WHATSAPP_PHONE_NUMBER_ID', 'WHATSAPP_TEMPLATE_LANG']) if (get(k)) secrets[k] = get(k)
  mkdirSync('supabase/.temp', { recursive: true })
  writeFileSync(secretsFile, Object.entries(secrets).map(([k, v]) => `${k}=${v}`).join('\n') + '\n')
  supa(`secrets set --env-file ${secretsFile} --project-ref ${REF}`)
  writeFileSync(secretsFile, '')
  supa(`functions deploy --project-ref ${REF} --use-api`)

  step('Scheduler: every-minute dispatch + 11 PM summary')
  const r = await fetch(`${API}/functions/v1/dispatch?task=setup`, { method: 'POST', headers: { Authorization: `Bearer ${dispatch}` } })
  console.log(r.ok ? '  cron registered' : `  cron setup failed: ${r.status} ${await r.text()}`)
}

// ---------------------------------------------------------------- Web app
if (want('web')) {
  step('Web app: build')
  const { anon } = apiKeys()
  sh('cd web && npm ci && npm run build', { env: { VITE_SUPABASE_URL: API, VITE_SUPABASE_ANON_KEY: anon } })

  step('Cloudflare Pages: deploy')
  sh(`npx -y wrangler@latest pages project create ${PAGES} --production-branch main`, { allowFail: true })
  sh(`npx -y wrangler@latest pages deploy web/dist --project-name ${PAGES} --branch main --commit-dirty=true`)

  step('Auth config: site URL and redirects')
  const cfg = readFileSync('supabase/config.toml', 'utf8')
    .replace(/site_url = ".*"/, `site_url = "${SITE}"`)
    .replace(/additional_redirect_urls = \[.*\]/, `additional_redirect_urls = ["${SITE}/admin", "http://localhost:5173/admin"]`)
  writeFileSync('supabase/config.toml', cfg)
  supa(`config push --project-ref ${REF} --yes`, { allowFail: true })
}

// ---------------------------------------------------------------- Venue + owner
if (want('owner') || want('web')) {
  const { service } = apiKeys()
  const h = { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' }
  const rest = (p, init = {}) => fetch(`${API}/rest/v1/${p}`, { ...init, headers: { ...h, Prefer: 'return=representation', ...(init.headers || {}) } })

  step('Venue settings: public URL + payment mode')
  const [venue] = await (await rest('venues?select=id,settings&limit=1')).json()
  const payment_mode = get('RAZORPAY_KEY_ID') ? 'razorpay' : (venue.settings?.payment_mode || 'simulated')
  await rest(`venues?id=eq.${venue.id}`, { method: 'PATCH', body: JSON.stringify({ settings: { ...venue.settings, public_url: SITE, payment_mode } }) })
  console.log(`  payment mode: ${payment_mode}`)

  if (OWNER_EMAIL) {
    step(`Owner login: ${OWNER_EMAIL}`)
    await rest('staff?on_conflict=venue_id,email', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates' }, body: JSON.stringify({ venue_id: venue.id, email: OWNER_EMAIL, name: OWNER_NAME, role: 'owner' }) })
    // Create the auth user up front (so nobody else can register this email), then
    // open a one-time link in this computer's browser to choose a password.
    await fetch(`${API}/auth/v1/admin/users`, { method: 'POST', headers: h, body: JSON.stringify({ email: OWNER_EMAIL, email_confirm: true, password: randomBytes(24).toString('base64') }) })
    const link = await (await fetch(`${API}/auth/v1/admin/generate_link`, { method: 'POST', headers: h, body: JSON.stringify({ type: 'recovery', email: OWNER_EMAIL, redirect_to: `${SITE}/admin` }) })).json()
    const url = link.action_link || link.properties?.action_link
    if (url) {
      const opener = platform() === 'darwin' ? 'open' : platform() === 'win32' ? 'start ""' : 'xdg-open'
      spawnSync(`${opener} "${url}"`, { shell: true, stdio: 'ignore' })
      console.log('  Opened a one-time "set your password" link in your browser.')
    } else console.log('  Could not create the set-password link:', JSON.stringify(link).slice(0, 200))
  }
}

console.log(`\n\x1b[1mDone.\x1b[0m  Site: ${SITE}   Owner app: ${SITE}/admin`)
if (get('RAZORPAY_KEY_ID')) console.log(`Razorpay webhook URL: ${API}/functions/v1/razorpay-webhook  (events: payment.captured, payment.failed, order.paid, refund.processed, refund.failed)`)
