import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Icon, Skeleton, useToast } from '../components/ui'
import { errorText, rpc } from '../lib/api'
import { useCatalog } from '../lib/catalog'
import { dateParts, inr, localDate, localDayStart, longDay, time } from '../lib/format'
import { PageHead, rank, useMe } from './AdminApp'
import { BlockSheet, BookingDetail, NewBookingSheet, RainSheet, type Res } from './BookingSheets'

const START_H = 5, END_H = 24, PX_PER_MIN = 1.5

export default function Schedule() {
  const me = useMe()
  const { data: cat } = useCatalog()
  const toast = useToast()
  const [date, setDate] = useState(localDate(0))
  const [rows, setRows] = useState<Res[] | null>(null)
  const [detail, setDetail] = useState<Res | null>(null)
  const [newAt, setNewAt] = useState<{ courtId?: string; start?: string } | null>(null)
  const [blockOpen, setBlockOpen] = useState(false)
  const [rainOpen, setRainOpen] = useState(false)
  const [now, setNow] = useState(Date.now())
  const scroller = useRef<HTMLDivElement>(null)

  const courts = useMemo(() => cat?.sports.flatMap((s) => s.courts.map((c) => ({ ...c, sport: s }))) ?? [], [cat])
  const dayStart = localDayStart(date)

  const load = useCallback(async () => {
    try {
      const from = localDayStart(date), to = new Date(from.getTime() + 86400000)
      const r = await rpc<{ reservations: Res[] }>('staff_schedule', { p_venue: me.venue_id, p_from: from.toISOString(), p_to: to.toISOString() })
      setRows(r.reservations)
    } catch (e) { toast(errorText(e), 'err'); setRows([]) }
  }, [date, me.venue_id, toast])

  useEffect(() => { setRows(null); load() }, [load])
  useEffect(() => {
    const t = setInterval(() => { setNow(Date.now()); if (document.visibilityState === 'visible') load() }, 30_000)
    return () => clearInterval(t)
  }, [load])
  useEffect(() => {
    if (!scroller.current || date !== localDate(0)) return
    const mins = (Date.now() - dayStart.getTime()) / 60000 - START_H * 60
    scroller.current.scrollTo({ top: Math.max(0, mins * PX_PER_MIN - 120), behavior: 'smooth' })
  }, [rows === null, date]) // eslint-disable-line react-hooks/exhaustive-deps

  const bookings = useMemo(() => {
    const m = new Map<string, Res>()
    for (const r of rows ?? []) if (r.booking_id && !m.has(r.booking_id)) m.set(r.booking_id, r)
    return [...m.values()]
  }, [rows])
  // Merge consecutive half-hour reservations of the same booking on the same court into one block.
  const blocks = useMemo(() => {
    const out: Res[] = []
    const sorted = [...(rows ?? [])].sort((a, b) => a.court_id.localeCompare(b.court_id) || a.starts_at.localeCompare(b.starts_at))
    for (const r of sorted) {
      const last = out[out.length - 1]
      if (last && r.booking_id && last.booking_id === r.booking_id && last.court_id === r.court_id && new Date(last.ends_at).getTime() === new Date(r.starts_at).getTime()) {
        out[out.length - 1] = { ...last, ends_at: r.ends_at }
      } else out.push(r)
    }
    return out
  }, [rows])
  const live = bookings.filter((b) => b.booking && ['confirmed', 'checked_in', 'completed', 'held'].includes(b.booking.status))
  const collected = live.reduce((a, b) => a + (b.booking?.paid_paise ?? 0), 0)
  const due = live.filter((b) => b.booking?.status !== 'held').reduce((a, b) => a + Math.max((b.booking!.total_paise - b.booking!.paid_paise), 0), 0)

  const hours = Array.from({ length: END_H - START_H }, (_, i) => START_H + i)
  const y = (iso: string) => ((new Date(iso).getTime() - dayStart.getTime()) / 60000 - START_H * 60) * PX_PER_MIN
  const nowY = (now - dayStart.getTime()) / 60000 * PX_PER_MIN - START_H * 60 * PX_PER_MIN
  const days = Array.from({ length: 10 }, (_, i) => localDate(i - 2))

  return (
    <div>
      <PageHead title="Schedule" sub={longDay(date + 'T12:00:00+05:30')}
        actions={<>
          <button className="btn btn-ghost btn-sm" onClick={() => setBlockOpen(true)}><Icon name="ban" className="size-4" />Block time</button>
          {rank(me.role) >= 2 && <button className="btn btn-ghost btn-sm" onClick={() => setRainOpen(true)}><Icon name="cloud" className="size-4" />Rain-out</button>}
          <button className="btn btn-volt btn-sm" onClick={() => setNewAt({})}><Icon name="plus" className="size-4" />New booking</button>
        </>} />

      <div className="-mx-4 overflow-x-auto px-4 no-scrollbar sm:mx-0 sm:px-0">
        <div className="flex gap-2">
          {days.map((d) => {
            const p = dateParts(d); const on = d === date
            return (
              <button key={d} onClick={() => setDate(d)} className={`flex w-16 shrink-0 flex-col items-center rounded-2xl border py-2 transition-all duration-300 ${on ? 'border-chalk bg-chalk text-ink-900' : 'border-line bg-white/[0.03] text-mist hover:text-chalk'}`}>
                <span className="text-[0.68rem] font-semibold uppercase tracking-wider opacity-70">{d === localDate(0) ? 'Today' : p.weekday}</span>
                <span className="display text-xl leading-tight">{p.day}</span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="mt-5 grid grid-cols-3 gap-3">
        <Kpi label="Bookings" value={rows ? String(live.length) : '–'} />
        <Kpi label="Collected" value={rows ? inr(collected) : '–'} />
        <Kpi label="Due at venue" value={rows ? inr(due) : '–'} tone={due ? 'text-volt-300' : ''} />
      </div>

      <div className="card mt-5 overflow-hidden">
        <div ref={scroller} className="relative max-h-[68dvh] overflow-auto">
          <div className="sticky top-0 z-20 grid border-b border-line bg-ink-850/95 backdrop-blur-xl" style={{ gridTemplateColumns: `3.5rem repeat(${courts.length}, minmax(8.5rem, 1fr))` }}>
            <div />
            {courts.map((c) => (
              <div key={c.id} className="border-l border-line px-3 py-3">
                <div className="text-sm font-semibold">{c.name}</div>
                <div className="text-xs text-fog">{c.sport.name}</div>
              </div>
            ))}
          </div>
          {!rows ? <div className="p-4"><Skeleton className="h-96" /></div> : (
            <div className="relative grid" style={{ gridTemplateColumns: `3.5rem repeat(${courts.length}, minmax(8.5rem, 1fr))`, height: (END_H - START_H) * 60 * PX_PER_MIN }}>
              <div className="relative">
                {hours.map((h) => (
                  <div key={h} className="absolute right-2 -translate-y-1/2 text-[0.7rem] tabular text-fog" style={{ top: (h - START_H) * 60 * PX_PER_MIN }}>
                    {h === 0 || h === 24 ? '12a' : h < 12 ? `${h}a` : h === 12 ? '12p' : `${h - 12}p`}
                  </div>
                ))}
              </div>
              {courts.map((c) => (
                <div key={c.id} className="relative border-l border-line">
                  {hours.map((h) => [0, 30].map((m) => {
                    const start = new Date(dayStart.getTime() + (h * 60 + m) * 60000).toISOString()
                    return (
                      <button key={`${h}-${m}`} aria-label={`New booking ${c.name} ${time(start)}`}
                        onClick={() => setNewAt({ courtId: c.id, start })}
                        className={`absolute inset-x-0 transition-colors hover:bg-volt-400/[0.06] ${m === 0 ? 'border-t border-line' : 'border-t border-dashed border-white/[0.03]'}`}
                        style={{ top: ((h - START_H) * 60 + m) * PX_PER_MIN, height: 30 * PX_PER_MIN }} />
                    )
                  }))}
                  {blocks.filter((r) => r.court_id === c.id).map((r) => <Block key={r.id} r={r} top={y(r.starts_at)} height={y(r.ends_at) - y(r.starts_at)} onClick={() => setDetail(r)} />)}
                </div>
              ))}
              {date === localDate(0) && nowY > 0 && nowY < (END_H - START_H) * 60 * PX_PER_MIN && (
                <div className="pointer-events-none absolute inset-x-0 z-10 flex items-center" style={{ top: nowY }}>
                  <span className="ml-[2.9rem] size-2.5 rounded-full bg-ember-500 shadow-[0_0_12px_rgb(242_85_74/0.9)]" />
                  <span className="h-px flex-1 bg-ember-500/80" />
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      <NewBookingSheet open={!!newAt} preset={newAt ?? {}} date={date} onClose={() => setNewAt(null)} onDone={() => { setNewAt(null); load() }} />
      <BookingDetail res={detail} onClose={() => setDetail(null)} onChanged={() => { load() }} />
      <BlockSheet open={blockOpen} date={date} onClose={() => setBlockOpen(false)} onDone={() => { setBlockOpen(false); load() }} />
      <RainSheet open={rainOpen} date={date} onClose={() => setRainOpen(false)} onDone={() => { setRainOpen(false); load() }} />
    </div>
  )
}

function Kpi({ label, value, tone = '' }: { label: string; value: string; tone?: string }) {
  return (
    <div className="card px-4 py-3.5">
      <div className="text-xs text-fog">{label}</div>
      <div className={`tabular display mt-1 text-xl sm:text-2xl ${tone}`}>{value}</div>
    </div>
  )
}

const TONE: Record<string, string> = {
  confirmed: 'border-mint-400/40 bg-mint-400/[0.12] text-chalk',
  checked_in: 'border-iris-400/50 bg-iris-500/[0.18] text-chalk',
  held: 'border-volt-400/50 bg-volt-400/[0.10] text-chalk border-dashed',
  completed: 'border-line-strong bg-white/[0.05] text-mist',
  no_show: 'border-ember-400/40 bg-ember-500/[0.10] text-mist',
}

function Block({ r, top, height, onClick }: { r: Res; top: number; height: number; onClick: () => void }) {
  if (r.kind === 'block') {
    return (
      <button onClick={onClick} className="absolute inset-x-1 z-[5] overflow-hidden rounded-xl border border-line-strong px-2.5 py-1.5 text-left text-xs text-mist transition hover:border-chalk/40"
        style={{ top: top + 1, height: height - 2, backgroundImage: 'repeating-linear-gradient(135deg, rgb(255 255 255 / 0.05) 0 6px, transparent 6px 12px)' }}>
        <div className="font-semibold capitalize text-chalk">{r.block_reason === 'district' ? 'District.in' : r.block_reason}</div>
        {r.note && <div className="truncate">{r.note}</div>}
      </button>
    )
  }
  const b = r.booking!
  const due = Math.max(b.total_paise - b.paid_paise, 0)
  return (
    <button onClick={onClick} className={`absolute inset-x-1 z-[5] overflow-hidden rounded-xl border px-2.5 py-1.5 text-left text-xs shadow-lg transition duration-200 hover:-translate-y-px hover:brightness-125 ${TONE[b.status] ?? TONE.completed}`}
      style={{ top: top + 1, height: height - 2 }}>
      <div className="flex items-center justify-between gap-1">
        <span className="truncate font-semibold">{b.customer_name || 'Guest'}</span>
        {b.status === 'checked_in' && <Icon name="check" className="size-3.5 shrink-0 text-iris-400" stroke={2.5} />}
      </div>
      {height > 40 && <div className="truncate text-mist">{time(b.starts_at)} – {time(b.ends_at)}</div>}
      {height > 60 && <div className="mt-0.5 truncate tabular">{due > 0 && b.status !== 'held' ? <span className="text-volt-300">{inr(due)} due</span> : b.status === 'held' ? <span className="text-volt-300">Awaiting payment</span> : <span className="text-mint-300">Paid</span>}</div>}
    </button>
  )
}
