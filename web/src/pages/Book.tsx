import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Icon, Sheet, Skeleton, Spinner, useToast } from '../components/ui'
import { errorText, rpc } from '../lib/api'
import { customerMemory, myBookings, useCatalog } from '../lib/catalog'
import { dateParts, durationLabel, hourOf, inr, localDate, longDay, time } from '../lib/format'
import type { Hold, Slot } from '../lib/types'
import { TopBar } from './Home'

type Quote = { subtotal_paise: number; discount_paise: number; total_paise: number; amount_due_now_paise: number; coupon_valid: boolean }

const PERIODS = [
  { key: 'morning', label: 'Morning', from: 0, to: 12, icon: 'light' },
  { key: 'afternoon', label: 'Afternoon', from: 12, to: 17, icon: 'light' },
  { key: 'evening', label: 'Evening & night', from: 17, to: 24, icon: 'bolt' },
]

export default function Book() {
  const { slug } = useParams()
  const [params, setParams] = useSearchParams()
  const { data } = useCatalog()
  const toast = useToast()
  const nav = useNavigate()
  const sport = data?.sports.find((s) => s.slug === slug)
  const windowDays = data?.settings.booking_window_days ?? 14
  const dates = useMemo(() => Array.from({ length: windowDays + 1 }, (_, i) => localDate(i)), [windowDays])
  const date = params.get('date') && dates.includes(params.get('date')!) ? params.get('date')! : dates[0]
  const [courtId, setCourtId] = useState<string | null>(null)
  const [slots, setSlots] = useState<Slot[] | null>(null)
  const [sel, setSel] = useState<string[]>([]) // starts_at, contiguous, same court
  const [open, setOpen] = useState(false)
  const reqId = useRef(0)

  const court = sport?.courts.find((c) => c.id === courtId) ?? sport?.courts[0]

  const load = useCallback(() => {
    if (!sport) return
    const id = ++reqId.current
    setSlots(null)
    rpc<Slot[]>('get_availability', { p_sport: sport.id, p_date: date })
      .then((r) => id === reqId.current && setSlots(r))
      .catch((e) => { setSlots([]); toast(errorText(e), 'err') })
  }, [sport, date, toast])

  useEffect(() => { load(); setSel([]) }, [load])
  useEffect(() => { setSel([]) }, [courtId])
  useEffect(() => {
    const t = setInterval(() => { if (!open && document.visibilityState === 'visible') load() }, 60_000)
    return () => clearInterval(t)
  }, [load, open])

  const courtSlots = useMemo(() => (slots ?? []).filter((s) => s.court_id === court?.id), [slots, court])
  const freeByCourt = useMemo(() => {
    const m: Record<string, number> = {}
    for (const s of slots ?? []) if (s.status === 'available') m[s.court_id] = (m[s.court_id] ?? 0) + 1
    return m
  }, [slots])

  const selected = courtSlots.filter((s) => sel.includes(s.starts_at))
  const total = selected.reduce((a, s) => a + s.price_paise, 0)
  const minSlots = sport?.min_slots ?? 1
  const maxSlots = sport?.max_slots ?? 8

  function toggle(s: Slot) {
    if (s.status !== 'available') return
    const idx = courtSlots.findIndex((x) => x.starts_at === s.starts_at)
    const selIdx = courtSlots.map((x, i) => (sel.includes(x.starts_at) ? i : -1)).filter((i) => i >= 0)
    if (sel.includes(s.starts_at)) {
      // Trim from the tapped edge, or reset to this slot if tapped in the middle.
      if (idx === selIdx[0]) setSel(sel.filter((x) => x !== s.starts_at))
      else if (idx === selIdx[selIdx.length - 1]) setSel(sel.filter((x) => x !== s.starts_at))
      else setSel([s.starts_at])
      return
    }
    if (!sel.length) {
      // First tap selects the minimum block if possible (e.g. 1 hour for cricket).
      const block = courtSlots.slice(idx, idx + minSlots)
      const contiguous = block.every((b, i) => b.status === 'available' && (i === 0 || block[i - 1].ends_at === b.starts_at))
      setSel(block.length === minSlots && contiguous ? block.map((b) => b.starts_at) : [s.starts_at])
      return
    }
    const lo = selIdx[0], hi = selIdx[selIdx.length - 1]
    if (idx < lo || idx > hi) {
      const range = idx < lo ? courtSlots.slice(idx, hi + 1) : courtSlots.slice(lo, idx + 1)
      const ok = range.every((b, i) => b.status === 'available' && (i === 0 || range[i - 1].ends_at === b.starts_at))
      if (ok && range.length <= maxSlots) setSel(range.map((b) => b.starts_at))
      else if (!ok) setSel([s.starts_at])
      else toast(`You can book up to ${durationLabel(maxSlots * (sport?.slot_minutes ?? 30))} at once`, 'info')
    }
  }

  if (data && !sport) {
    return <div className="min-h-dvh"><TopBar minimal /><div className="mx-auto max-w-lg p-8 text-center text-mist">That sport is not available. <Link className="text-volt-400" to="/">Go back</Link></div></div>
  }

  return (
    <div className="min-h-dvh pb-40">
      <TopBar minimal />
      <main className="mx-auto max-w-3xl px-5">
        {/* Header */}
        <div className="flex items-center gap-3 pt-6">
          <Link to="/" className="grid size-10 place-items-center rounded-full border border-line-strong bg-white/5 text-mist transition hover:text-chalk" aria-label="Back"><Icon name="arrowLeft" className="size-4.5" /></Link>
          <div className="flex gap-1 rounded-full border border-line bg-white/[0.03] p-1">
            {data?.sports.map((s) => (
              <Link key={s.id} to={`/book/${s.slug}?date=${date}`} replace
                className={`rounded-full px-4 py-2 text-sm font-semibold transition-all duration-300 ${s.slug === slug ? 'bg-chalk text-ink-900 shadow' : 'text-mist hover:text-chalk'}`}>{s.name}</Link>
            ))}
          </div>
        </div>

        <h1 className="display mt-7 text-3xl sm:text-4xl">Pick your time</h1>
        <p className="mt-1.5 text-mist">{sport ? `${sport.slot_minutes}-minute slots${minSlots > 1 ? `, minimum ${durationLabel(minSlots * sport.slot_minutes)}` : ''}. Tap a start time, then tap again to extend.` : ' '}</p>

        {/* Dates */}
        <div className="-mx-5 mt-6 overflow-x-auto px-5 no-scrollbar">
          <div className="flex gap-2">
            {dates.map((d, i) => {
              const p = dateParts(d)
              const active = d === date
              return (
                <button key={d} onClick={() => setParams({ date: d }, { replace: true })}
                  className={`flex w-[4.25rem] shrink-0 flex-col items-center rounded-2xl border py-2.5 transition-all duration-300 ${active ? 'border-volt-400 bg-volt-400 text-ink-900 shadow-[0_10px_30px_-12px_rgb(212_255_58/0.7)]' : 'border-line bg-white/[0.03] text-mist hover:border-line-strong hover:text-chalk'}`}>
                  <span className="text-[0.7rem] font-semibold uppercase tracking-wider opacity-80">{i === 0 ? 'Today' : i === 1 ? 'Tmrw' : p.weekday}</span>
                  <span className="display mt-0.5 text-2xl leading-none">{p.day}</span>
                  <span className="mt-0.5 text-[0.7rem] opacity-70">{p.month}</span>
                </button>
              )
            })}
          </div>
        </div>

        {/* Courts */}
        {sport && sport.courts.length > 1 && (
          <div className="mt-6 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {sport.courts.map((c) => {
              const active = c.id === court?.id
              return (
                <button key={c.id} onClick={() => setCourtId(c.id)}
                  className={`rounded-2xl border px-4 py-3 text-left transition-all duration-300 ${active ? 'border-chalk/60 bg-white/[0.08]' : 'border-line bg-white/[0.02] hover:border-line-strong'}`}>
                  <div className="font-semibold">{c.name}</div>
                  <div className="text-xs text-mist">{slots ? `${freeByCourt[c.id] ?? 0} slots free` : 'Checking…'}</div>
                </button>
              )
            })}
          </div>
        )}
        {sport && sport.courts.length === 1 && court && (
          <div className="mt-6 flex flex-wrap items-center gap-2 text-sm text-mist">
            <span className="chip">{court.name}</span>{court.surface && <span className="chip">{court.surface}</span>}{court.format && <span className="chip">{court.format}</span>}
          </div>
        )}

        {/* Slots */}
        <div className="mt-8 space-y-8">
          {!slots && [0, 1].map((i) => <div key={i}><Skeleton className="mb-3 h-5 w-32" /><div className="grid grid-cols-3 gap-2 sm:grid-cols-4">{Array.from({ length: 8 }).map((_, j) => <Skeleton key={j} className="h-16" />)}</div></div>)}
          {slots && courtSlots.length === 0 && (
            <div className="card p-10 text-center text-mist">No slots on this day. Try another date.</div>
          )}
          {slots && PERIODS.map((p) => {
            const list = courtSlots.filter((s) => { const h = hourOf(s.starts_at); return h >= p.from && h < p.to })
            if (!list.length) return null
            const free = list.filter((s) => s.status === 'available').length
            return (
              <section key={p.key} className="animate-fade">
                <div className="mb-3 flex items-baseline justify-between">
                  <h2 className="text-sm font-semibold text-mist">{p.label}</h2>
                  <span className="text-xs text-fog">{free ? `${free} open` : 'Full'}</span>
                </div>
                <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                  {list.map((s) => {
                    const on = sel.includes(s.starts_at)
                    const off = s.status !== 'available'
                    return (
                      <button key={s.starts_at} onClick={() => toggle(s)} disabled={off}
                        className={`relative rounded-2xl border px-2 py-3 text-center transition-all duration-200 ease-out
                          ${on ? 'scale-[1.02] border-volt-400 bg-volt-400 text-ink-900 shadow-[0_10px_30px_-14px_rgb(212_255_58/0.9)]'
                            : off ? 'cursor-not-allowed border-transparent bg-white/[0.02] text-fog/60'
                            : 'border-line bg-white/[0.035] hover:-translate-y-0.5 hover:border-volt-400/50 hover:bg-white/[0.06]'}`}>
                        <div className={`tabular text-[0.95rem] font-semibold ${off ? 'line-through decoration-1' : ''}`}>{time(s.starts_at)}</div>
                        <div className={`tabular mt-0.5 text-xs ${on ? 'text-ink-900/70' : 'text-fog'}`}>{off ? (s.status === 'past' ? 'Gone' : 'Booked') : inr(s.price_paise)}</div>
                      </button>
                    )
                  })}
                </div>
              </section>
            )
          })}
        </div>
      </main>

      {/* Summary bar */}
      <div className={`fixed inset-x-0 bottom-0 z-40 transition-all duration-500 ease-[cubic-bezier(0.2,0.9,0.2,1)] ${selected.length ? 'translate-y-0 opacity-100' : 'translate-y-full opacity-0'}`}>
        <div className="mx-auto max-w-3xl px-3 safe-bottom">
          <div className="flex items-center justify-between gap-4 rounded-[1.5rem] border border-line-strong bg-ink-800/90 p-3 pl-5 shadow-2xl backdrop-blur-xl">
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold">
                {selected.length ? `${time(selected[0].starts_at)} – ${time(selected[selected.length - 1].ends_at)}` : ''}
              </div>
              <div className="truncate text-xs text-mist">{durationLabel(selected.length * (sport?.slot_minutes ?? 30))} · {court?.name} · {longDay(date + 'T12:00:00+05:30')}{selected.length < minSlots ? ` · add ${minSlots - selected.length} more` : ''}</div>
            </div>
            <button className="btn btn-volt shrink-0" disabled={selected.length < minSlots} onClick={() => setOpen(true)}>
              <span className="tabular">{inr(total)}</span><Icon name="arrowRight" className="size-4.5" />
            </button>
          </div>
        </div>
      </div>

      {sport && court && (
        <Checkout open={open} onClose={() => setOpen(false)} sportId={sport.id} sportName={sport.name} courtName={court.name}
          slots={selected} onDone={(h) => {
            myBookings.add({ token: h.token, ref: h.ref, starts_at: selected[0].starts_at, sport: sport.name })
            nav(`/b/${h.token}`)
          }} onTaken={() => { setOpen(false); setSel([]); load() }} />
      )}
    </div>
  )
}

function Checkout({ open, onClose, sportId, sportName, courtName, slots, onDone, onTaken }: {
  open: boolean; onClose: () => void; sportId: string; sportName: string; courtName: string; slots: Slot[]
  onDone: (h: Hold) => void; onTaken: () => void
}) {
  const toast = useToast()
  const { data } = useCatalog()
  const mem = customerMemory.get()
  const [name, setName] = useState(mem.name)
  const [phone, setPhone] = useState(mem.phone)
  const [coupon, setCoupon] = useState('')
  const [applied, setApplied] = useState('')
  const [quote, setQuote] = useState<Quote | null>(null)
  const [busy, setBusy] = useState(false)
  const payload = useMemo(() => slots.map((s) => ({ court_id: s.court_id, starts_at: s.starts_at })), [slots])

  useEffect(() => {
    if (!open || !slots.length) return
    rpc<Quote>('quote_slots', { p_sport: sportId, p_slots: payload, p_coupon: applied || null }).then(setQuote).catch(() => setQuote(null))
  }, [open, payload, applied, sportId, slots.length])

  const phoneDigits = phone.replace(/\D/g, '').slice(-10)
  const valid = name.trim().length > 1 && phoneDigits.length === 10 && /^[6-9]/.test(phoneDigits)

  async function applyCoupon() {
    const q = await rpc<Quote>('quote_slots', { p_sport: sportId, p_slots: payload, p_coupon: coupon })
    if (q.coupon_valid) { setApplied(coupon.trim().toUpperCase()); toast(`Saved ${inr(q.discount_paise)}`) }
    else toast('That code is not valid for this booking', 'err')
  }

  async function submit() {
    setBusy(true)
    try {
      customerMemory.set({ name: name.trim(), phone: phoneDigits })
      const h = await rpc<Hold>('create_hold', { p_sport: sportId, p_slots: payload, p_name: name.trim(), p_phone: phoneDigits, p_coupon: applied || null })
      onDone(h)
    } catch (e) {
      toast(errorText(e), 'err')
      if ((e as { code?: string }).code === 'SLOT_TAKEN') onTaken()
    } finally { setBusy(false) }
  }

  const advance = data?.settings.advance_percent ?? 100
  return (
    <Sheet open={open} onClose={onClose} title="Confirm your booking">
      {slots.length > 0 && (
        <div className="rounded-2xl border border-line bg-white/[0.03] p-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="font-semibold">{sportName} · {courtName}</div>
              <div className="mt-0.5 text-sm text-mist">{longDay(slots[0].starts_at)}</div>
              <div className="text-sm text-mist">{time(slots[0].starts_at)} – {time(slots[slots.length - 1].ends_at)}</div>
            </div>
            <span className="chip text-volt-300 border-volt-400/30">{durationLabel(slots.length * ((new Date(slots[0].ends_at).getTime() - new Date(slots[0].starts_at).getTime()) / 60000))}</span>
          </div>
        </div>
      )}
      <div className="mt-5 space-y-4">
        <div>
          <label className="label" htmlFor="nm">Your name</label>
          <input id="nm" className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Team captain's name" autoComplete="name" />
        </div>
        <div>
          <label className="label" htmlFor="ph">WhatsApp number</label>
          <div className="flex items-center gap-2">
            <span className="field w-auto shrink-0 text-mist">+91</span>
            <input id="ph" className="field tabular" value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^\d ]/g, ''))} inputMode="numeric" placeholder="98765 43210" autoComplete="tel-national" maxLength={12} />
          </div>
          <p className="mt-1.5 text-xs text-fog">Your confirmation and reminder come here.</p>
        </div>
        <div>
          <label className="label" htmlFor="cp">Promo code</label>
          {applied ? (
            <div className="flex items-center justify-between rounded-[0.85rem] border border-mint-400/40 bg-mint-400/10 px-4 py-3 text-sm">
              <span className="flex items-center gap-2 font-semibold text-mint-300"><Icon name="tag" className="size-4" />{applied} applied</span>
              <button className="text-mist hover:text-chalk" onClick={() => { setApplied(''); setCoupon('') }}>Remove</button>
            </div>
          ) : (
            <div className="flex gap-2">
              <input id="cp" className="field uppercase" value={coupon} onChange={(e) => setCoupon(e.target.value)} placeholder="Optional" />
              <button className="btn btn-ghost" disabled={!coupon.trim()} onClick={applyCoupon}>Apply</button>
            </div>
          )}
        </div>
      </div>

      <div className="mt-6 space-y-2 border-t border-line pt-5 text-sm">
        <Row k="Slots" v={inr(quote?.subtotal_paise ?? 0)} />
        {!!quote?.discount_paise && <Row k="Discount" v={'− ' + inr(quote.discount_paise)} tone="text-mint-300" />}
        <Row k="Total" v={inr(quote?.total_paise ?? 0)} strong />
        {advance < 100 && quote && <Row k={`Pay now (${advance}%)`} v={inr(quote.amount_due_now_paise)} />}
      </div>

      <button className="btn btn-volt mt-6 w-full py-4 text-base" disabled={!valid || busy || !quote} onClick={submit}>
        {busy ? <Spinner /> : <>Continue to pay {quote ? inr(quote.amount_due_now_paise) : ''}<Icon name="arrowRight" className="size-4.5" /></>}
      </button>
      <p className="mt-3 flex items-center justify-center gap-1.5 text-xs text-fog"><Icon name="shield" className="size-3.5" />Slot held for {data?.settings.hold_minutes ?? 10} minutes while you pay</p>
    </Sheet>
  )
}

function Row({ k, v, strong, tone = '' }: { k: string; v: string; strong?: boolean; tone?: string }) {
  return (
    <div className={`flex items-center justify-between ${strong ? 'pt-1 text-base font-semibold' : 'text-mist'} ${tone}`}>
      <span>{k}</span><span className="tabular">{v}</span>
    </div>
  )
}
