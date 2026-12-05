// Razorpay webhook: confirms bookings on payment, tracks refunds. Configure in Razorpay Dashboard
// with events payment.captured, order.paid, payment.failed, refund.processed, refund.failed.
import { admin, hmacHex, json, safeEqual } from '../_shared/util.ts'

Deno.serve(async (req) => {
  const raw = await req.text()
  const secret = Deno.env.get('RAZORPAY_WEBHOOK_SECRET')
  const sig = req.headers.get('x-razorpay-signature') || ''
  if (!secret || !safeEqual(await hmacHex(secret, raw), sig)) return json({ error: 'bad signature' }, 401)

  const evt = JSON.parse(raw)
  const db = admin()
  const eventId = req.headers.get('x-razorpay-event-id') || `${evt.event}:${evt.payload?.payment?.entity?.id ?? evt.payload?.refund?.entity?.id}`
  const { error: dup } = await db.from('webhook_events').insert({ provider: 'razorpay', event_id: eventId, payload: evt })
  if (dup) return json({ ok: true, duplicate: true }) // already processed

  try {
    if (evt.event === 'payment.captured' || evt.event === 'order.paid') {
      const p = evt.payload.payment.entity
      const { data: pay } = await db.from('payments').select('booking_id').eq('provider_order_id', p.order_id).limit(1).maybeSingle()
      const bookingId = pay?.booking_id ?? p.notes?.booking_id ?? evt.payload.order?.entity?.notes?.booking_id
      if (bookingId) {
        const { error } = await db.rpc('apply_payment', {
          p_booking: bookingId, p_method: 'razorpay', p_amount: p.amount, p_order_id: p.order_id, p_payment_id: p.id,
          p_raw: p, p_staff: null, p_actor: 'razorpay',
        })
        if (error) throw error
      }
    } else if (evt.event === 'payment.failed') {
      const p = evt.payload.payment.entity
      await db.from('payments').update({ status: 'failed', raw: p }).eq('provider_order_id', p.order_id).eq('status', 'created')
    } else if (evt.event === 'refund.processed' || evt.event === 'refund.failed') {
      const r = evt.payload.refund.entity
      await db.from('refunds').update({ status: evt.event === 'refund.processed' ? 'processed' : 'failed', error: r.error_description ?? null }).eq('provider_refund_id', r.id)
    }
    await db.from('webhook_events').update({ processed_at: new Date().toISOString() }).eq('provider', 'razorpay').eq('event_id', eventId)
    return json({ ok: true })
  } catch (e) {
    // Let Razorpay retry: remove the dedupe row so the retry is processed.
    await db.from('webhook_events').delete().eq('provider', 'razorpay').eq('event_id', eventId)
    return json({ error: String((e as Error).message || e) }, 500)
  }
})
