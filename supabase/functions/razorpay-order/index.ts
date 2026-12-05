// Creates a Razorpay order for a held booking. Called by the booking page with the booking's secret token.
import { admin, cors, json, razorpayAuth } from '../_shared/util.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const { token } = await req.json()
    if (!token || typeof token !== 'string') return json({ error: 'Missing booking' }, 400)
    const db = admin()
    const { data: b } = await db.from('bookings').select('id, venue_id, ref, status, amount_due_now_paise, paid_paise, hold_expires_at, venues(name)')
      .eq('access_token', token).single()
    if (!b) return json({ error: 'Booking not found' }, 404)
    if (b.status !== 'held') return json({ error: 'This booking is not awaiting payment' }, 409)
    if (b.hold_expires_at && new Date(b.hold_expires_at) < new Date()) return json({ error: 'The hold has expired. Please book again.' }, 409)
    const amount = Math.max(b.amount_due_now_paise - b.paid_paise, 0)
    if (amount < 100) return json({ error: 'Nothing to pay' }, 409)

    // Reuse an open order for this booking so retries do not create duplicates.
    const { data: open } = await db.from('payments').select('provider_order_id, amount_paise').eq('booking_id', b.id).eq('status', 'created').eq('amount_paise', amount).maybeSingle()
    const rz = razorpayAuth()
    let orderId = open?.provider_order_id as string | undefined
    if (!orderId) {
      const r = await fetch('https://api.razorpay.com/v1/orders', {
        method: 'POST', headers: { Authorization: rz.header, 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount, currency: 'INR', receipt: b.ref, notes: { booking_id: b.id, ref: b.ref } }),
      })
      const o = await r.json()
      if (!r.ok) return json({ error: o?.error?.description || 'Payment provider error' }, 502)
      orderId = o.id
      await db.from('payments').insert({ venue_id: b.venue_id, booking_id: b.id, method: 'razorpay', provider_order_id: orderId, amount_paise: amount, status: 'created' })
    }
    // deno-lint-ignore no-explicit-any
    return json({ key_id: rz.id, order_id: orderId, amount, venue_name: (b as any).venues?.name ?? 'Third Umpire' })
  } catch (e) {
    return json({ error: String((e as Error).message || e) }, 500)
  }
})
