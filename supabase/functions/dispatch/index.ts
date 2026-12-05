// Runs every minute (pg_cron): housekeeping, sends queued WhatsApp messages, issues Razorpay refunds.
import { admin, json, razorpayAuth } from '../_shared/util.ts'

const WA_VERSION = 'v21.0'

async function sendWhatsApp(to: string, body: string, template?: string | null, params?: unknown) {
  const token = Deno.env.get('WHATSAPP_TOKEN'), phoneId = Deno.env.get('WHATSAPP_PHONE_NUMBER_ID')
  if (!token || !phoneId) return { ok: false, skipped: true, error: 'WhatsApp not configured' }
  const payload = template
    ? {
      messaging_product: 'whatsapp', to, type: 'template',
      template: {
        name: template, language: { code: Deno.env.get('WHATSAPP_TEMPLATE_LANG') || 'en' },
        // Template body variables, in order: {{1}}, {{2}}, ... (the outbox stores them as an ordered array)
        components: Array.isArray(params) && params.length ? [{ type: 'body', parameters: params.map((v) => ({ type: 'text', text: String(v ?? '') })) }] : [],
      },
    }
    : { messaging_product: 'whatsapp', to, type: 'text', text: { body, preview_url: true } }
  const r = await fetch(`https://graph.facebook.com/${WA_VERSION}/${phoneId}/messages`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  })
  const j = await r.json().catch(() => ({}))
  return r.ok ? { ok: true, id: j.messages?.[0]?.id as string } : { ok: false, error: j.error?.message || `HTTP ${r.status}` }
}

Deno.serve(async (req) => {
  const auth = req.headers.get('authorization') || ''
  if (auth !== `Bearer ${Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')}` && auth !== `Bearer ${Deno.env.get('DISPATCH_SECRET') ?? '-'}`) return json({ error: 'unauthorized' }, 401)
  const db = admin()
  const report: Record<string, unknown> = {}

  // One-time: register the every-minute cron job that calls this function.
  if (new URL(req.url).searchParams.get('task') === 'setup') {
    const secret = Deno.env.get('DISPATCH_SECRET')
    if (!secret) return json({ error: 'DISPATCH_SECRET not set' }, 400)
    const url = `${Deno.env.get('SUPABASE_URL')}/functions/v1/dispatch`
    const { data, error } = await db.rpc('setup_scheduler', { p_dispatch_url: url, p_secret: secret })
    return json(error ? { error: error.message } : data, error ? 500 : 200)
  }

  // 1. Housekeeping
  report.expired = (await db.rpc('expire_holds')).data
  report.completed = (await db.rpc('complete_past_bookings')).data
  report.queued = (await db.rpc('queue_scheduled_messages')).data

  // 2. Outbox
  const { data: msgs } = await db.rpc('claim_outbox', { p_limit: 25 })
  let sent = 0, failed = 0
  for (const m of msgs ?? []) {
    const r = await sendWhatsApp(m.recipient, m.body, m.template_name, m.template_params)
    if (r.skipped) {
      await db.from('outbox').update({ status: 'skipped', error: r.error }).eq('id', m.id)
      continue
    }
    await db.rpc('complete_outbox', { p_id: m.id, p_ok: r.ok, p_provider_id: r.ok ? r.id : null, p_error: r.ok ? null : r.error })
    r.ok ? sent++ : failed++
  }
  report.sent = sent; report.failed = failed

  // 3. Refunds owed on Razorpay payments
  const { data: refunds } = await db.from('refunds').select('id, amount_paise, payment_id, payments(provider_payment_id, method)').eq('status', 'pending').limit(10)
  let refunded = 0
  for (const f of refunds ?? []) {
    // deno-lint-ignore no-explicit-any
    const pay = (f as any).payments
    if (pay?.method !== 'razorpay' || !pay.provider_payment_id) { await db.from('refunds').update({ status: 'manual' }).eq('id', f.id); continue }
    try {
      const rz = razorpayAuth()
      const r = await fetch(`https://api.razorpay.com/v1/payments/${pay.provider_payment_id}/refund`, {
        method: 'POST', headers: { Authorization: rz.header, 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount: f.amount_paise, speed: 'normal', notes: { refund_id: f.id } }),
      })
      const j = await r.json()
      if (r.ok) { await db.from('refunds').update({ status: j.status === 'processed' ? 'processed' : 'processing', provider_refund_id: j.id }).eq('id', f.id); refunded++ }
      else await db.from('refunds').update({ status: 'failed', error: j.error?.description }).eq('id', f.id)
    } catch (e) {
      await db.from('refunds').update({ error: String((e as Error).message) }).eq('id', f.id)
    }
  }
  report.refunds = refunded
  return json(report)
})
