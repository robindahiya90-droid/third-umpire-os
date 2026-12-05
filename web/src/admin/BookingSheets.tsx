import { useEffect, useMemo, useState } from 'react'
import { Icon, Sheet, Spinner, StatusBadge, useToast } from '../components/ui'
import { errorText, rpc } from '../lib/api'
import { useCatalog } from '../lib/catalog'
import { durationLabel, inr, localDayStart, longDay, phoneDisplay, time } from '../lib/format'
import type { BookingStatus, Slot } from '../lib/types'
import { rank, useMe } from './AdminApp'

export type Res = {
  id: string; court_id: string; kind: 'booking' | 'block'; block_reason?: string; note?: string
  starts_at: string; ends_at: string; booking_id?: string
  booking?: {
    ref: string; status: BookingStatus; source: string; total_paise: number; paid_paise: number; refunded_paise: number
    customer_name?: string; customer_phone?: string; notes?: string; token: string; starts_at: string; ends_at: string
  }
}

function Seg<T extends string>({ value, onChange, options }: { value: T; onChange: (v: T) => void; options: { v: T; label: string }[] }) {
  return (
    <div className="grid gap-1 rounded-2xl border border-line bg-white/[0.03] p-1" style={{ gridTemplateColumns: `repeat(${options.length}, 1fr)` }}>
      {options.map((o) => (
        <button key={o.v} type="button" onClick={() => onChange(o.v)} className={`rounded-xl px-2 py-2 text-sm font-semibold transition-all duration-200 ${value === o.v ? 'bg-chalk text-ink-900 shadow' : 'text-mist hover:text-chalk'}`}>{o.label}</button>
      ))}
    </div>
  )
}

/* ------------------------------------------------------------------ New booking (walk-in / phone) */
export function NewBookingSheet({ open, preset, date, onClose, onDone }: { open: boolean; preset: { courtId?: string; start?: string }; date: string; onClose: () => void; onDone: () => void }) {
  const { data: cat } = useCatalog()
  const toast = useToast()
  const courts = useMemo(() => cat?.sports.flatMap((s) => s.courts.map((c) => ({ ...c, sport: s }))) ?? [], [cat])
  const [courtId, setCourtId] = useState('')
  const [start, setStart] = useState('')
  const [n, setN] = useState(2)
  const [slots, setSlots] = useState<Slot[]>([])
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [source, setSource] = useState<'walk_in' | 'phone'>('walk_in')
  const [pay, setPay] = useState<'cash' | 'upi_counter' | 'pay_link' | 'unpaid'>('cash')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const court = courts.find((c) => c.id === courtId)

  useEffect(() => {
    if (!open) return
    const c = courts.find((x) => x.id === preset.courtId) ?? courts[0]
    setCourtId(c?.id ?? ''); setStart(preset.start ?? ''); setN(c?.sport.min_slots ?? 1)
    setName(''); setPhone(''); setNotes(''); setPay('cash'); setSource('walk_in')
  }, [open, preset.courtId, preset.start, courts])

  useEffect(() => {
    if (!open || !court) return
    rpc<Slot[]>('get_availability', { p_sport: court.sport.id, p_date: date }).then((r) => setSlots(r.filter((s) => s.court_id === court.id))).catch(() => setSlots([]))
  }, [open, court, date])

  const idx = slots.findIndex((s) => new Date(s.starts_at).getTime() === new Date(start).getTime())
  const chosen = idx >= 0 ? slots.slice(idx, idx + n) : []
  const clash = chosen.some((s) => s.status === 'booked') || chosen.length < n
  const total = chosen.reduce((a, s) => a + s.price_paise, 0)
  const phoneDigits = phone.replace(/\D/g, '').slice(-10)

  async function submit() {
    setBusy(true)
    try {
      await rpc('staff_create_booking', {
        p_sport: court!.sport.id, p_slots: chosen.map((s) => ({ court_id: s.court_id, starts_at: s.starts_at })),
        p_name: name || 'Walk-in', p_phone: phoneDigits, p_source: source, p_payment: pay, p_amount_paise: null, p_notes: notes || null, p_coupon: null,
      })
      toast(pay === 'pay_link' ? 'Booking held. Payment link sent on WhatsApp.' : 'Booking added')
      onDone()
    } catch (e) { toast(errorText(e), 'err') } finally { setBusy(false) }
  }

  return (
    <Sheet open={open} onClose={onClose} title="New booking">
      <div className="space-y-4">
        <div>
          <label className="label">Court</label>
          <div className="grid grid-cols-3 gap-2">
            {courts.map((c) => (
              <button key={c.id} onClick={() => { setCourtId(c.id); setN(c.sport.min_slots) }} className={`rounded-xl border px-3 py-2 text-left text-sm transition ${c.id === courtId ? 'border-chalk/60 bg-white/[0.08]' : 'border-line hover:border-line-strong'}`}>
                <div className="font-semibold">{c.name}</div><div className="text-xs text-fog">{c.sport.name}</div>
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="label" htmlFor="st">Start · {longDay(date + 'T12:00:00+05:30').split(',')[0]}</label>
            <select id="st" className="field" value={start} onChange={(e) => setStart(e.target.value)}>
              <option value="">Choose…</option>
              {slots.map((s) => <option key={s.starts_at} value={s.starts_at} disabled={s.status === 'booked'}>{time(s.starts_at)}{s.status === 'booked' ? ' (booked)' : s.status === 'past' ? ' (started)' : ''}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Duration</label>
            <div className="flex items-center justify-between rounded-[0.85rem] border border-line-strong bg-black/25 p-1">
              <button className="grid size-9 place-items-center rounded-lg hover:bg-white/5" onClick={() => setN(Math.max(court?.sport.min_slots ?? 1, n - 1))}><Icon name="minus" className="size-4" /></button>
              <span className="text-sm font-semibold">{durationLabel(n * (court?.sport.slot_minutes ?? 30))}</span>
              <button className="grid size-9 place-items-center rounded-lg hover:bg-white/5" onClick={() => setN(Math.min(court?.sport.max_slots ?? 8, n + 1))}><Icon name="plus" className="size-4" /></button>
            </div>
          </div>
        </div>
        {start && clash && <p className="text-sm text-ember-400">Part of that time is already taken.</p>}
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label" htmlFor="nn">Name</label><input id="nn" className="field" value={name} onChange={(e) => setName(e.target.value)} placeholder="Walk-in" /></div>
          <div><label className="label" htmlFor="pp">Mobile</label><input id="pp" className="field tabular" inputMode="numeric" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="10 digits" /></div>
        </div>
        <div><label className="label">Came in by</label><Seg value={source} onChange={setSource} options={[{ v: 'walk_in', label: 'Walk-in' }, { v: 'phone', label: 'Phone call' }]} /></div>
        <div>
          <label className="label">Payment</label>
          <Seg value={pay} onChange={setPay} options={[{ v: 'cash', label: 'Cash' }, { v: 'upi_counter', label: 'UPI' }, { v: 'pay_link', label: 'Send link' }, { v: 'unpaid', label: 'Later' }]} />
          <p className="mt-1.5 text-xs text-fog">{pay === 'pay_link' ? 'Customer gets a WhatsApp link; the slot is held until they pay.' : pay === 'unpaid' ? 'Confirmed now, full amount due at the venue.' : `Records ${inr(total)} received at the counter.`}</p>
        </div>
        <div><label className="label" htmlFor="no">Note</label><input id="no" className="field" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Optional" /></div>
      </div>
      <button className="btn btn-volt mt-6 w-full py-3.5" disabled={busy || !start || clash || phoneDigits.length !== 10} onClick={submit}>
        {busy ? <Spinner /> : <>Add booking · <span className="tabular">{inr(total)}</span></>}
      </button>
    </Sheet>
  )
}

/* ------------------------------------------------------------------ Booking detail */
export function BookingDetail({ res, onClose, onChanged }: { res: Res | null; onClose: () => void; onChanged: () => void }) {
  const me = useMe()
  const toast = useToast()
  const [view, setView] = useState<'main' | 'pay' | 'cancel'>('main')
  const [amount, setAmount] = useState('')
  const [method, setMethod] = useState<'cash' | 'upi_counter'>('cash')
  const [refundMode, setRefundMode] = useState<'policy' | 'full' | 'none'>('policy')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [b, setB] = useState(res?.booking)
  useEffect(() => { setView('main'); setB(res?.booking); setAmount(res?.booking ? String(Math.max(res.booking.total_paise - res.booking.paid_paise, 0) / 100) : ''); setReason('') }, [res])

  async function act(fn: string, args: Record<string, unknown>, msg: string) {
    setBusy(true)
    try { await rpc(fn, args); toast(msg); onChanged(); onClose() } catch (e) { toast(errorText(e), 'err') } finally { setBusy(false) }
  }

  if (res?.kind === 'block') {
    return (
      <Sheet open={!!res} onClose={onClose} title="Blocked time">
        <p className="text-mist"><span className="capitalize">{res.block_reason === 'district' ? 'District.in booking' : res.block_reason}</span> · {time(res.starts_at)} – {time(res.ends_at)}</p>
        {res.note && <p className="mt-2">{res.note}</p>}
        <button className="btn btn-danger mt-6 w-full" disabled={busy} onClick={() => act('staff_unblock', { p_reservation: res.id }, 'Time reopened for booking')}>Remove block</button>
      </Sheet>
    )
  }

  const due = b ? Math.max(b.total_paise - b.paid_paise, 0) : 0
  const bookingId = res?.booking_id
  return (
    <Sheet open={!!res && !!b} onClose={onClose} title={b ? `#${b.ref}` : ''}>
      {b && (
        <>
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="display text-2xl">{b.customer_name || 'Guest'}</div>
              {b.customer_phone && <div className="tabular text-mist">{phoneDisplay(b.customer_phone)}</div>}
            </div>
            <StatusBadge status={b.status} />
          </div>
          <div className="mt-4 flex gap-2">
            {b.customer_phone && <a className="btn btn-ghost btn-sm" href={`tel:+${b.customer_phone}`}><Icon name="phone" className="size-4" />Call</a>}
            {b.customer_phone && <a className="btn btn-ghost btn-sm" href={`https://wa.me/${b.customer_phone}`} target="_blank" rel="noreferrer"><Icon name="whatsapp" className="size-4" />WhatsApp</a>}
            <button className="btn btn-ghost btn-sm" onClick={() => { navigator.clipboard?.writeText(`${location.origin}/b/${b.token}`); toast('Booking link copied') }}><Icon name="copy" className="size-4" />Link</button>
          </div>
          <div className="mt-5 space-y-2 rounded-2xl border border-line bg-white/[0.03] p-4 text-sm">
            <Row k="When" v={`${longDay(b.starts_at)}, ${time(b.starts_at)} – ${time(b.ends_at)}`} />
            <Row k="Source" v={b.source.replace('_', ' ')} />
            <Row k="Total" v={inr(b.total_paise)} />
            <Row k="Paid" v={inr(b.paid_paise)} />
            {b.refunded_paise > 0 && <Row k="Refunded" v={inr(b.refunded_paise)} />}
            {due > 0 && !['cancelled', 'expired'].includes(b.status) && <Row k="Due" v={inr(due)} strong />}
            {b.notes && <Row k="Note" v={b.notes} />}
          </div>

          {view === 'main' && (
            <div className="mt-5 grid grid-cols-2 gap-2">
              {b.status === 'confirmed' && <button className="btn btn-mint" disabled={busy} onClick={() => act('staff_set_status', { p_booking: bookingId, p_status: 'checked_in' }, 'Checked in')}><Icon name="check" className="size-4.5" />Check in</button>}
              {due > 0 && ['confirmed', 'checked_in', 'held', 'completed'].includes(b.status) && <button className="btn btn-volt" onClick={() => setView('pay')}><Icon name="wallet" className="size-4.5" />Take payment</button>}
              {b.status === 'confirmed' && new Date(b.starts_at).getTime() < Date.now() && <button className="btn btn-ghost" disabled={busy} onClick={() => act('staff_set_status', { p_booking: bookingId, p_status: 'no_show' }, 'Marked as no-show')}>No-show</button>}
              {['held', 'confirmed'].includes(b.status) && <button className="btn btn-danger" onClick={() => setView('cancel')}>Cancel</button>}
            </div>
          )}

          {view === 'pay' && (
            <div className="mt-5 space-y-3 animate-fade">
              <Seg value={method} onChange={setMethod} options={[{ v: 'cash', label: 'Cash' }, { v: 'upi_counter', label: 'UPI at counter' }]} />
              <div className="flex items-center gap-2"><span className="field w-auto text-mist">₹</span><input className="field tabular" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></div>
              <div className="grid grid-cols-2 gap-2">
                <button className="btn btn-ghost" onClick={() => setView('main')}>Back</button>
                <button className="btn btn-volt" disabled={busy || !(Number(amount) > 0)} onClick={() => act('staff_record_payment', { p_booking: bookingId, p_method: method, p_amount_paise: Math.round(Number(amount) * 100) }, 'Payment recorded')}>Record {inr(Math.round(Number(amount) * 100))}</button>
              </div>
            </div>
          )}

          {view === 'cancel' && (
            <div className="mt-5 space-y-3 animate-fade">
              <label className="label">Refund</label>
              <Seg value={refundMode} onChange={setRefundMode} options={[{ v: 'policy', label: 'As per policy' }, ...(rank(me.role) >= 2 ? [{ v: 'full' as const, label: 'Full' }] : []), { v: 'none', label: 'None' }]} />
              <input className="field" placeholder="Reason (sent to customer)" value={reason} onChange={(e) => setReason(e.target.value)} />
              <div className="grid grid-cols-2 gap-2">
                <button className="btn btn-ghost" onClick={() => setView('main')}>Back</button>
                <button className="btn btn-danger" disabled={busy} onClick={() => act('staff_cancel_booking', { p_booking: bookingId, p_reason: reason, p_refund_mode: refundMode }, 'Booking cancelled')}>Cancel booking</button>
              </div>
            </div>
          )}
        </>
      )}
    </Sheet>
  )
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return <div className={`flex justify-between gap-4 ${strong ? 'font-semibold text-volt-300' : ''}`}><span className="text-mist">{k}</span><span className="text-right capitalize tabular">{v}</span></div>
}

/* ------------------------------------------------------------------ Block & rain */
function useCourtsAndTimes(date: string) {
  const { data: cat } = useCatalog()
  const courts = useMemo(() => cat?.sports.flatMap((s) => s.courts.map((c) => ({ ...c, sport: s }))) ?? [], [cat])
  const times = useMemo(() => {
    const d0 = localDayStart(date).getTime()
    return Array.from({ length: 49 }, (_, i) => new Date(d0 + i * 30 * 60000).toISOString())
  }, [date])
  return { courts, times }
}

function CourtPicker({ courts, value, onChange }: { courts: { id: string; name: string; sport: { name: string } }[]; value: string[]; onChange: (v: string[]) => void }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {courts.map((c) => {
        const on = value.includes(c.id)
        return (
          <button key={c.id} onClick={() => onChange(on ? value.filter((x) => x !== c.id) : [...value, c.id])} className={`rounded-xl border px-3 py-2 text-left text-sm transition ${on ? 'border-chalk/60 bg-white/[0.08]' : 'border-line hover:border-line-strong'}`}>
            <div className="flex items-center justify-between font-semibold">{c.name}{on && <Icon name="check" className="size-4 text-volt-400" />}</div><div className="text-xs text-fog">{c.sport.name}</div>
          </button>
        )
      })}
    </div>
  )
}

export function BlockSheet({ open, date, onClose, onDone }: { open: boolean; date: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const { courts, times } = useCourtsAndTimes(date)
  const [sel, setSel] = useState<string[]>([])
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [reason, setReason] = useState('district')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) { setSel(courts[0] ? [courts[0].id] : []); setFrom(times[38]); setTo(times[40]); setNote('') } }, [open, courts, times])
  return (
    <Sheet open={open} onClose={onClose} title="Block time">
      <p className="mb-4 text-sm text-mist">Stops online booking for this time. Use it for District.in bookings, maintenance or private events.</p>
      <div className="space-y-4">
        <CourtPicker courts={courts} value={sel} onChange={setSel} />
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">From</label><select className="field" value={from} onChange={(e) => setFrom(e.target.value)}>{times.slice(0, -1).map((t) => <option key={t} value={t}>{time(t)}</option>)}</select></div>
          <div><label className="label">To</label><select className="field" value={to} onChange={(e) => setTo(e.target.value)}>{times.slice(1).map((t) => <option key={t} value={t}>{time(t)}</option>)}</select></div>
        </div>
        <div><label className="label">Reason</label>
          <select className="field" value={reason} onChange={(e) => setReason(e.target.value)}>
            <option value="district">District.in booking</option><option value="maintenance">Maintenance</option><option value="tournament">Tournament</option><option value="private">Private event</option><option value="other">Other</option>
          </select>
        </div>
        <input className="field" placeholder="Note (e.g. customer name)" value={note} onChange={(e) => setNote(e.target.value)} />
      </div>
      <button className="btn btn-volt mt-6 w-full py-3.5" disabled={busy || !sel.length || to <= from} onClick={async () => {
        setBusy(true)
        try { await rpc('staff_block', { p_courts: sel, p_from: from, p_to: to, p_reason: reason, p_note: note || null }); toast('Time blocked'); onDone() }
        catch (e) { toast(errorText(e), 'err') } finally { setBusy(false) }
      }}>{busy ? <Spinner /> : 'Block time'}</button>
    </Sheet>
  )
}

export function RainSheet({ open, date, onClose, onDone }: { open: boolean; date: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast()
  const { courts, times } = useCourtsAndTimes(date)
  const [sel, setSel] = useState<string[]>([])
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => { if (open) { setSel(courts.map((c) => c.id)); setFrom(times[34]); setTo(times[48]) } }, [open, courts, times])
  return (
    <Sheet open={open} onClose={onClose} title="Rain-out">
      <p className="mb-4 text-sm text-mist">Cancels every booking in this window with a full refund, messages each customer on WhatsApp, and blocks the courts.</p>
      <div className="space-y-4">
        <CourtPicker courts={courts} value={sel} onChange={setSel} />
        <div className="grid grid-cols-2 gap-3">
          <div><label className="label">From</label><select className="field" value={from} onChange={(e) => setFrom(e.target.value)}>{times.slice(0, -1).map((t) => <option key={t} value={t}>{time(t)}</option>)}</select></div>
          <div><label className="label">To</label><select className="field" value={to} onChange={(e) => setTo(e.target.value)}>{times.slice(1).map((t) => <option key={t} value={t}>{time(t)}</option>)}</select></div>
        </div>
      </div>
      <button className="btn btn-danger mt-6 w-full py-3.5" disabled={busy || !sel.length || to <= from} onClick={async () => {
        setBusy(true)
        try {
          const r = await rpc<{ cancelled: number; refund_paise: number }>('staff_rain_out', { p_courts: sel, p_from: from, p_to: to, p_reason: 'Rain' })
          toast(`${r.cancelled} booking${r.cancelled === 1 ? '' : 's'} cancelled · ${inr(r.refund_paise)} refunded`); onDone()
        } catch (e) { toast(errorText(e), 'err') } finally { setBusy(false) }
      }}>{busy ? <Spinner /> : <><Icon name="cloud" className="size-4.5" />Call off play</>}</button>
    </Sheet>
  )
}
