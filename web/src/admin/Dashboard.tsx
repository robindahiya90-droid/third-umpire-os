import { useEffect, useState } from 'react'
import { Skeleton, useToast } from '../components/ui'
import { errorText, rpc } from '../lib/api'
import { dateParts, inr, localDate } from '../lib/format'
import { PageHead, useMe } from './AdminApp'

type Dash = {
  collected_paise: number; refunded_paise: number; bookings: number; booked_value_paise: number; dues_paise: number
  cancelled: number; no_shows: number; occupancy_pct: number
  by_method: Record<string, number>; by_source: Record<string, number>; by_hour: Record<string, number>
  daily: { date: string; collected_paise: number; bookings: number }[]
}

const RANGES = [
  { k: '7', label: '7 days', from: -6, to: 0 },
  { k: '30', label: '30 days', from: -29, to: 0 },
  { k: 'next7', label: 'Next 7 days', from: 0, to: 6 },
]
const METHOD: Record<string, string> = { razorpay: 'Online', simulated: 'Online (demo)', cash: 'Cash', upi_counter: 'UPI at counter' }
const SOURCE: Record<string, string> = { web: 'Website', walk_in: 'Walk-in', phone: 'Phone', owner_app: 'Owner app', district: 'District.in', recurring: 'Recurring' }

export default function Dashboard() {
  const me = useMe()
  const toast = useToast()
  const [range, setRange] = useState(RANGES[0])
  const [d, setD] = useState<Dash | null>(null)
  useEffect(() => {
    setD(null)
    rpc<Dash>('staff_dashboard', { p_venue: me.venue_id, p_from: localDate(range.from), p_to: localDate(range.to) }).then(setD).catch((e) => toast(errorText(e), 'err'))
  }, [range, me.venue_id, toast])

  const maxDay = Math.max(1, ...(d?.daily.map((x) => x.collected_paise) ?? [1]))
  const maxHour = Math.max(1, ...Object.values(d?.by_hour ?? { a: 1 }))
  const net = (d?.collected_paise ?? 0) - (d?.refunded_paise ?? 0)

  return (
    <div>
      <PageHead title="Insights" sub="Money, occupancy and where bookings come from"
        actions={<div className="flex gap-1 rounded-full border border-line bg-white/[0.03] p-1">
          {RANGES.map((r) => <button key={r.k} onClick={() => setRange(r)} className={`rounded-full px-3.5 py-1.5 text-sm font-semibold transition ${range.k === r.k ? 'bg-chalk text-ink-900' : 'text-mist hover:text-chalk'}`}>{r.label}</button>)}
        </div>} />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Kpi label="Net collected" value={d ? inr(net) : null} sub={d && d.refunded_paise ? `${inr(d.refunded_paise)} refunded` : 'after refunds'} accent />
        <Kpi label="Bookings" value={d ? String(d.bookings) : null} sub={d ? `${inr(d.booked_value_paise)} booked value` : ''} />
        <Kpi label="Occupancy" value={d ? `${d.occupancy_pct}%` : null} sub="of open court time" />
        <Kpi label="Dues" value={d ? inr(d.dues_paise) : null} sub={d ? `${d.cancelled} cancelled · ${d.no_shows} no-shows` : ''} />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-[1.6fr_1fr]">
        <div className="card p-5">
          <div className="flex items-baseline justify-between"><h2 className="font-semibold">Money collected per day</h2><span className="text-xs text-fog">₹, payments received</span></div>
          {!d ? <Skeleton className="mt-4 h-52" /> : (
            <div className="mt-6 flex h-52 items-end gap-1.5">
              {d.daily.map((x, i) => {
                const p = dateParts(x.date)
                const h = (x.collected_paise / maxDay) * 100
                return (
                  <div key={x.date} className="group relative flex h-full flex-1 flex-col items-center justify-end">
                    <div className="pointer-events-none absolute -top-1 z-10 -translate-y-full rounded-lg border border-line-strong bg-ink-800 px-2 py-1 text-xs opacity-0 shadow-xl transition group-hover:opacity-100 whitespace-nowrap">
                      {p.day} {p.month}: <span className="tabular font-semibold">{inr(x.collected_paise)}</span> · {x.bookings} bookings
                    </div>
                    <div className="w-full rounded-t-md bg-gradient-to-t from-volt-500/70 to-volt-400 transition-all duration-700 ease-out group-hover:from-volt-400 group-hover:to-volt-200"
                      style={{ height: `${Math.max(h, x.collected_paise ? 3 : 1)}%`, transitionDelay: `${i * 20}ms`, opacity: x.collected_paise ? 1 : 0.15 }} />
                  </div>
                )
              })}
            </div>
          )}
          {d && (
            <div className="mt-2 flex gap-1.5 border-t border-line pt-2">
              {d.daily.map((x, i) => <span key={x.date} className="flex-1 text-center text-[0.65rem] tabular text-fog">{d.daily.length <= 10 || i % 5 === 0 ? dateParts(x.date).day : ''}</span>)}
            </div>
          )}
        </div>
        <div className="card p-5">
          <h2 className="font-semibold">Busiest hours</h2>
          <p className="text-xs text-fog">Booked half-hours by start time</p>
          {!d ? <Skeleton className="mt-4 h-52" /> : (
            <div className="mt-5 grid grid-cols-5 gap-1.5">
              {Array.from({ length: 19 }, (_, i) => i + 5).map((h) => {
                const v = d.by_hour[String(h)] ?? 0
                return (
                  <div key={h} className="rounded-lg px-1 py-2 text-center" style={{ background: `rgb(212 255 58 / ${0.04 + 0.6 * (v / maxHour)})` }} title={`${v} booked`}>
                    <div className={`text-[0.7rem] font-semibold ${v / maxHour > 0.55 ? 'text-ink-900' : 'text-mist'}`}>{h === 12 ? '12p' : h > 12 ? `${h - 12}p` : `${h}a`}</div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2">
        <Breakdown title="How customers paid" data={d?.by_method} labels={METHOD} money />
        <Breakdown title="Where bookings came from" data={d?.by_source} labels={SOURCE} />
      </div>
    </div>
  )
}

function Kpi({ label, value, sub, accent }: { label: string; value: string | null; sub?: string; accent?: boolean }) {
  return (
    <div className={`card relative overflow-hidden p-5 ${accent ? 'border-volt-400/25' : ''}`}>
      {accent && <div className="absolute -right-10 -top-10 size-32 rounded-full bg-volt-400/15 blur-2xl" />}
      <div className="relative text-xs text-fog">{label}</div>
      {value === null ? <Skeleton className="mt-2 h-8 w-24" /> : <div className="tabular display relative mt-1 text-3xl">{value}</div>}
      {sub && <div className="relative mt-1 text-xs text-mist">{sub}</div>}
    </div>
  )
}

function Breakdown({ title, data, labels, money }: { title: string; data?: Record<string, number>; labels: Record<string, string>; money?: boolean }) {
  const entries = Object.entries(data ?? {}).sort((a, b) => b[1] - a[1])
  const total = entries.reduce((a, [, v]) => a + v, 0) || 1
  return (
    <div className="card p-5">
      <h2 className="font-semibold">{title}</h2>
      {!data ? <Skeleton className="mt-4 h-28" /> : entries.length === 0 ? <p className="mt-4 text-sm text-fog">Nothing in this period yet.</p> : (
        <div className="mt-4 space-y-3">
          {entries.map(([k, v]) => (
            <div key={k}>
              <div className="flex justify-between text-sm"><span>{labels[k] ?? k}</span><span className="tabular text-mist">{money ? inr(v) : v} · {Math.round((v / total) * 100)}%</span></div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/5"><div className="h-full rounded-full bg-iris-400 transition-all duration-700" style={{ width: `${(v / total) * 100}%` }} /></div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
