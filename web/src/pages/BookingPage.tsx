import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Icon, Sheet, Skeleton, Spinner, StatusBadge, useCountdown, useToast } from '../components/ui'
import { FUNCTIONS_URL, errorText, rpc, supabase } from '../lib/api'
import { day, durationLabel, inr, longDay, minutesBetween, time } from '../lib/format'
import type { BookingView } from '../lib/types'
import { TopBar } from './Home'

declare global {
  interface Window { Razorpay?: new (opts: Record<string, unknown>) => { open: () => void; on: (e: string, cb: (r: unknown) => void) => void } }
}

function loadRazorpay(): Promise<void> {
  if (window.Razorpay) return Promise.resolve()
  return new Promise((res, rej) => {
    const s = document.createElement('script')
    s.src = 'https://checkout.razorpay.com/v1/checkout.js'
    s.onload = () => res(); s.onerror = () => rej(new Error('Could not load payment window'))
    document.body.appendChild(s)
  })
}

export default function BookingPage() {
  const { token = '' } = useParams()
  const toast = useToast()
  const [b, setB] = useState<BookingView | null>(null)
  const [missing, setMissing] = useState(false)
  const [paying, setPaying] = useState(false)
  const [demoOpen, setDemoOpen] = useState(false)
  const [cancelOpen, setCancelOpen] = useState(false)
  const [justConfirmed, setJustConfirmed] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await rpc<BookingView | null>('get_booking', { p_token: token })
      if (!r) setMissing(true)
      else setB((prev) => { if (prev?.status === 'held' && r.status === 'confirmed') setJustConfirmed(true); return r })
      return r
    } catch { setMissing(true); return null }
  }, [token])

  useEffect(() => { load() }, [load])
  const cd = useCountdown(b?.status === 'held' ? b.hold_expires_at : null)
  useEffect(() => { if (cd && cd.ms === 0 && b?.status === 'held') { const t = setTimeout(load, 1500); return () => clearTimeout(t) } }, [cd, b?.status, load])

  async function pollUntilSettled() {
    for (let i = 0; i < 20; i++) {
      const r = await load()
      if (r && r.status !== 'held') return
      await new Promise((x) => setTimeout(x, 1500))
    }
  }

  async function pay() {
    if (!b) return
    if (b.payment_mode === 'simulated') { setDemoOpen(true); return }
    setPaying(true)
    try {
      await loadRazorpay()
      const { data: sess } = await supabase.auth.getSession()
      const res = await fetch(`${FUNCTIONS_URL}/razorpay-order`, {
        method: 'POST', headers: { 'Content-Type': 'application/json', apikey: import.meta.env.VITE_SUPABASE_ANON_KEY || '', Authorization: `Bearer ${sess.session?.access_token || import.meta.env.VITE_SUPABASE_ANON_KEY || ''}` },
        body: JSON.stringify({ token }),
      })
      const o = await res.json()
      if (!res.ok) throw new Error(o.error || 'Could not start payment')
      const rz = new window.Razorpay!({
        key: o.key_id, order_id: o.order_id, amount: o.amount, currency: 'INR', name: o.venue_name,
        description: `${b.sport} · ${b.ref}`, prefill: { name: b.customer.name, contact: '+' + b.customer.phone },
        theme: { color: '#0a0a0c' },
        handler: async () => { toast('Payment received. Confirming…', 'info'); await pollUntilSettled(); setPaying(false) },
        modal: { ondismiss: () => setPaying(false) },
      })
      rz.on('payment.failed', () => { toast('Payment failed. You can try again.', 'err'); setPaying(false) })
      rz.open()
    } catch (e) { toast(errorText(e), 'err'); setPaying(false) }
  }

  if (missing) return (
    <div className="min-h-dvh"><TopBar minimal />
      <div className="mx-auto max-w-md px-5 py-20 text-center"><h1 className="display text-2xl">Booking not found</h1><p className="mt-2 text-mist">Check the link from your WhatsApp message.</p><Link to="/" className="btn btn-volt mt-6">Book a slot</Link></div>
    </div>
  )

  const mins = b ? minutesBetween(b.starts_at, b.ends_at) : 0
  const courts = b ? [...new Set(b.slots?.map((s) => s.court) ?? [])].join(', ') : ''
  const due = b ? Math.max(b.total_paise - b.paid_paise, 0) : 0
  const gcal = b ? `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(`${b.sport} at ${b.venue.name}`)}&dates=${toGcal(b.starts_at)}/${toGcal(b.ends_at)}&details=${encodeURIComponent(`Booking ${b.ref} · ${courts}\n${location.href}`)}&location=${encodeURIComponent(b.venue.address || '')}` : '#'
  const share = b ? `https://wa.me/?text=${encodeURIComponent(`${b.sport} at ${b.venue.name}\n${longDay(b.starts_at)}, ${time(b.starts_at)} – ${time(b.ends_at)} (${courts})\n${b.venue.map_url || ''}`)}` : '#'

  return (
    <div className="min-h-dvh pb-16">
      <TopBar minimal />
      <main className="mx-auto max-w-lg px-5 pt-8">
        {!b ? <Skeleton className="h-[32rem]" /> : (
          <>
            {/* Hero state */}
            <div className="animate-rise text-center">
              {b.status === 'held' ? (
                <>
                  <div className="relative mx-auto grid size-24 place-items-center">
                    <svg viewBox="0 0 100 100" className="absolute inset-0 -rotate-90">
                      <circle cx="50" cy="50" r="45" fill="none" stroke="rgb(255 255 255 / 0.08)" strokeWidth="6" />
                      <circle cx="50" cy="50" r="45" fill="none" stroke="var(--color-volt-400)" strokeWidth="6" strokeLinecap="round"
                        strokeDasharray={283} strokeDashoffset={283 - 283 * Math.min(1, (cd?.ms ?? 0) / 600000)} className="transition-[stroke-dashoffset] duration-1000 ease-linear" />
                    </svg>
                    <span className="tabular display text-xl">{cd?.label ?? '–'}</span>
                  </div>
                  <h1 className="display mt-5 text-3xl">Your slot is on hold</h1>
                  <p className="mt-2 text-mist">Pay within the time above to lock it in.</p>
                </>
              ) : ['confirmed', 'checked_in'].includes(b.status) ? (
                <>
                  <div className={`mx-auto grid size-24 place-items-center rounded-full bg-mint-400/15 text-mint-400 ${justConfirmed ? 'animate-[rise_0.6s_cubic-bezier(0.2,1.4,0.4,1)_both]' : ''}`}>
                    <div className="grid size-16 place-items-center rounded-full bg-mint-400 text-ink-900 shadow-[0_0_60px_-10px_rgb(79_227_165/0.8)]"><Icon name="check" className="size-8" stroke={3} /></div>
                  </div>
                  <h1 className="display mt-5 text-3xl">You're booked{b.customer.name ? `, ${b.customer.name.split(' ')[0]}` : ''}!</h1>
                  <p className="mt-2 text-mist">Confirmation sent to your WhatsApp.</p>
                </>
              ) : (
                <>
                  <div className="mx-auto grid size-20 place-items-center rounded-full bg-white/5 text-mist"><Icon name={b.status === 'completed' ? 'check' : 'ban'} className="size-8" /></div>
                  <h1 className="display mt-5 text-3xl">{b.status === 'expired' ? 'Hold expired' : b.status === 'completed' ? 'Thanks for playing' : b.status === 'cancelled' ? 'Booking cancelled' : 'Booking closed'}</h1>
                  {b.status === 'expired' && <p className="mt-2 text-mist">The slot was released because payment did not complete.</p>}
                  {b.refunded_paise > 0 && <p className="mt-2 text-mist">Refund of {inr(b.refunded_paise)} is on its way.</p>}
                </>
              )}
            </div>

            {/* Ticket */}
            <div className="card relative mt-8 animate-rise overflow-hidden [animation-delay:80ms]">
              <div className="flex items-center justify-between border-b border-dashed border-line-strong px-6 py-4">
                <span className="tabular text-sm text-mist">#{b.ref}</span>
                <StatusBadge status={b.status} />
              </div>
              <div className="px-6 py-6">
                <div className="eyebrow">{b.venue.name}</div>
                <div className="display mt-2 text-2xl">{b.sport}</div>
                <div className="mt-1 text-mist">{courts}</div>
                <div className="mt-6 grid grid-cols-2 gap-4">
                  <Info icon="calendar" k="Date" v={day(b.starts_at)} />
                  <Info icon="clock" k="Time" v={`${time(b.starts_at)} – ${time(b.ends_at)}`} sub={durationLabel(mins)} />
                </div>
              </div>
              <div className="absolute left-0 top-[3.6rem] size-5 -translate-x-1/2 rounded-full bg-ink-900" />
              <div className="absolute right-0 top-[3.6rem] size-5 translate-x-1/2 rounded-full bg-ink-900" />
              <div className="space-y-2 border-t border-line bg-black/20 px-6 py-5 text-sm">
                <Line k="Total" v={inr(b.total_paise)} />
                {b.discount_paise > 0 && <Line k="Discount applied" v={inr(b.discount_paise)} />}
                <Line k="Paid" v={inr(b.paid_paise)} />
                {['confirmed', 'checked_in'].includes(b.status) && due > 0 && <Line k="Pay at venue" v={inr(due)} strong />}
                {b.refunded_paise > 0 && <Line k="Refunded" v={inr(b.refunded_paise)} />}
              </div>
            </div>

            {/* Actions */}
            {b.status === 'held' && (
              <button className="btn btn-volt mt-6 w-full py-4 text-base animate-rise" onClick={pay} disabled={paying || (cd?.ms ?? 1) === 0}>
                {paying ? <Spinner /> : <>Pay {inr(Math.max(b.amount_due_now_paise - b.paid_paise, 0))} securely<Icon name="arrowRight" className="size-4.5" /></>}
              </button>
            )}
            {['confirmed', 'checked_in'].includes(b.status) && (
              <div className="mt-6 grid animate-rise grid-cols-3 gap-2 [animation-delay:160ms]">
                <a className="btn btn-ghost flex-col gap-1.5 py-4 text-xs" href={b.venue.map_url} target="_blank" rel="noreferrer"><Icon name="pin" />Directions</a>
                <a className="btn btn-ghost flex-col gap-1.5 py-4 text-xs" href={gcal} target="_blank" rel="noreferrer"><Icon name="calendar" />Calendar</a>
                <a className="btn btn-ghost flex-col gap-1.5 py-4 text-xs" href={share} target="_blank" rel="noreferrer"><Icon name="share" />Tell the team</a>
              </div>
            )}
            {['expired', 'cancelled', 'completed'].includes(b.status) && (
              <Link to="/" className="btn btn-volt mt-6 w-full py-4 text-base">Book another slot<Icon name="arrowRight" className="size-4.5" /></Link>
            )}
            {b.can_cancel && b.status === 'confirmed' && (
              <button className="mt-6 w-full text-center text-sm text-fog underline-offset-4 transition hover:text-ember-400 hover:underline" onClick={() => setCancelOpen(true)}>Cancel booking</button>
            )}
            {b.venue.phone && <p className="mt-8 text-center text-sm text-fog">Questions? Call <a className="text-mist underline-offset-4 hover:underline" href={`tel:${b.venue.phone.replace(/\s/g, '')}`}>{b.venue.phone}</a></p>}
          </>
        )}
      </main>

      {b && <DemoPay open={demoOpen} onClose={() => setDemoOpen(false)} booking={b} token={token} onPaid={async () => { setDemoOpen(false); await load() }} />}
      {b && (
        <Sheet open={cancelOpen} onClose={() => setCancelOpen(false)} title="Cancel this booking?">
          <p className="text-mist">{b.sport}, {longDay(b.starts_at)} at {time(b.starts_at)}.</p>
          <div className="mt-5 rounded-2xl border border-line bg-white/[0.03] p-4">
            <div className="flex justify-between text-sm"><span className="text-mist">Refund under our policy</span><span className="tabular font-semibold">{inr(b.refund_if_cancelled_paise)}</span></div>
            <p className="mt-2 text-xs text-fog">Refunds go back to your original payment method in 5 to 7 working days.</p>
          </div>
          <div className="mt-6 grid grid-cols-2 gap-3">
            <button className="btn btn-ghost" onClick={() => setCancelOpen(false)}>Keep it</button>
            <button className="btn btn-danger" onClick={async () => {
              try { await rpc('cancel_my_booking', { p_token: token }); toast('Booking cancelled'); setCancelOpen(false); load() }
              catch (e) { toast(errorText(e), 'err') }
            }}>Yes, cancel</button>
          </div>
        </Sheet>
      )}
    </div>
  )
}

function DemoPay({ open, onClose, booking, token, onPaid }: { open: boolean; onClose: () => void; booking: BookingView; token: string; onPaid: () => void }) {
  const [method, setMethod] = useState<'upi' | 'card'>('upi')
  const [busy, setBusy] = useState(false)
  const toast = useToast()
  const amount = Math.max(booking.amount_due_now_paise - booking.paid_paise, 0)
  return (
    <Sheet open={open} onClose={onClose} title="Payment">
      <div className="chip mb-4 border-iris-400/40 bg-iris-500/10 text-iris-400">Demo mode · no real money moves</div>
      <div className="flex items-baseline justify-between"><span className="text-mist">{booking.venue.name}</span><span className="tabular display text-3xl">{inr(amount)}</span></div>
      <div className="mt-5 grid grid-cols-2 gap-2">
        {(['upi', 'card'] as const).map((m) => (
          <button key={m} onClick={() => setMethod(m)} className={`rounded-2xl border px-4 py-4 text-left transition ${method === m ? 'border-chalk/60 bg-white/[0.08]' : 'border-line hover:border-line-strong'}`}>
            <div className="font-semibold">{m === 'upi' ? 'UPI' : 'Card'}</div><div className="text-xs text-mist">{m === 'upi' ? 'GPay, PhonePe, Paytm' : 'Visa, Mastercard, RuPay'}</div>
          </button>
        ))}
      </div>
      <button className="btn btn-volt mt-6 w-full py-4 text-base" disabled={busy} onClick={async () => {
        setBusy(true)
        try { await new Promise((r) => setTimeout(r, 900)); await rpc('simulate_payment', { p_token: token }); onPaid() }
        catch (e) { toast(errorText(e), 'err') } finally { setBusy(false) }
      }}>{busy ? <><Spinner />Processing</> : <>Pay {inr(amount)}</>}</button>
    </Sheet>
  )
}

function Info({ icon, k, v, sub }: { icon: string; k: string; v: string; sub?: string }) {
  return (
    <div className="flex gap-3">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-white/5 text-volt-400"><Icon name={icon} className="size-4.5" /></span>
      <div><div className="text-xs text-fog">{k}</div><div className="font-semibold">{v}</div>{sub && <div className="text-xs text-mist">{sub}</div>}</div>
    </div>
  )
}

function Line({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return <div className={`flex justify-between ${strong ? 'font-semibold text-volt-300' : 'text-mist'}`}><span>{k}</span><span className="tabular">{v}</span></div>
}

function toGcal(iso: string) {
  return new Date(iso).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
}
