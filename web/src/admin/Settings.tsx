import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { NavLink, Route, Routes } from 'react-router-dom'
import { Icon, Skeleton, Spinner, useToast } from '../components/ui'
import { supabase } from '../lib/api'
import { useCatalog } from '../lib/catalog'
import { inr } from '../lib/format'
import { PageHead, useMe } from './AdminApp'

const TABS = [
  { to: '', label: 'Venue', el: <VenueTab /> },
  { to: 'sports', label: 'Sports & courts', el: <SportsTab /> },
  { to: 'hours', label: 'Hours', el: <HoursTab /> },
  { to: 'pricing', label: 'Pricing', el: <PricingTab /> },
  { to: 'policies', label: 'Booking rules', el: <PoliciesTab /> },
  { to: 'coupons', label: 'Promo codes', el: <CouponsTab /> },
  { to: 'messages', label: 'WhatsApp messages', el: <MessagesTab /> },
  { to: 'staff', label: 'Staff', el: <StaffTab /> },
]

export default function Settings() {
  return (
    <div>
      <PageHead title="Settings" sub="Change anything here. It goes live instantly, no developer needed." />
      <div className="-mx-4 overflow-x-auto px-4 no-scrollbar sm:mx-0 sm:px-0">
        <div className="flex gap-1 border-b border-line">
          {TABS.map((t) => (
            <NavLink key={t.to} to={`/admin/settings/${t.to}`} end className={({ isActive }) => `relative whitespace-nowrap px-3.5 py-3 text-sm font-semibold transition ${isActive ? 'text-chalk after:absolute after:inset-x-2 after:-bottom-px after:h-0.5 after:rounded-full after:bg-volt-400' : 'text-fog hover:text-mist'}`}>{t.label}</NavLink>
          ))}
        </div>
      </div>
      <div className="mt-6 animate-fade">
        <Routes>{TABS.map((t) => <Route key={t.to} path={t.to} element={t.el} />)}</Routes>
      </div>
    </div>
  )
}

/* ------------------------------------------------------------------ helpers */
function Section({ title, sub, children, action }: { title: string; sub?: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="card p-5 sm:p-6">
      <div className="mb-5 flex items-start justify-between gap-4"><div><h2 className="display text-lg">{title}</h2>{sub && <p className="mt-0.5 text-sm text-mist">{sub}</p>}</div>{action}</div>
      {children}
    </section>
  )
}
function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return <div><label className="label">{label}</label>{children}{hint && <p className="mt-1 text-xs text-fog">{hint}</p>}</div>
}
function Toggle({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button type="button" onClick={() => onChange(!on)} className="flex w-full items-center justify-between gap-4 rounded-xl py-1 text-left text-sm">
      <span>{label}</span>
      <span className={`relative h-6 w-11 shrink-0 rounded-full transition-colors duration-300 ${on ? 'bg-volt-400' : 'bg-white/10'}`}>
        <span className={`absolute top-0.5 size-5 rounded-full bg-white shadow transition-all duration-300 ease-[cubic-bezier(0.3,1.4,0.5,1)] ${on ? 'left-[1.4rem] bg-ink-900' : 'left-0.5'}`} />
      </span>
    </button>
  )
}
function SaveBar({ dirty, busy, onSave }: { dirty: boolean; busy: boolean; onSave: () => void }) {
  return (
    <div className={`sticky bottom-20 z-20 mt-4 flex justify-end transition-all duration-300 lg:bottom-6 ${dirty ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-3 opacity-0'}`}>
      <button className="btn btn-volt shadow-2xl" disabled={busy} onClick={onSave}>{busy ? <Spinner /> : <><Icon name="check" className="size-4.5" />Save changes</>}</button>
    </div>
  )
}
const rupees = (p: number) => String((p ?? 0) / 100)
const paise = (r: string) => Math.round(Number(r || 0) * 100)
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

function useRows<T>(table: string, order = 'created_at') {
  const me = useMe()
  const toast = useToast()
  const [rows, setRows] = useState<T[] | null>(null)
  const load = useCallback(() => {
    supabase.from(table).select('*').eq('venue_id', me.venue_id).order(order).then(({ data, error }) => { if (error) toast(error.message, 'err'); setRows((data as T[]) ?? []) })
  }, [table, order, me.venue_id, toast])
  useEffect(() => { load() }, [load])
  return { rows, setRows, load }
}

async function saveRow(table: string, row: Record<string, unknown>, toast: (t: string, tone?: 'ok' | 'err') => void) {
  const { id, created_at: _c, updated_at: _u, ...rest } = row as { id?: string; created_at?: string; updated_at?: string }
  void _c; void _u
  const r = id ? await supabase.from(table).update(rest).eq('id', id) : await supabase.from(table).insert(rest)
  if (r.error) { toast(r.error.message, 'err'); return false }
  return true
}

/* ------------------------------------------------------------------ Venue */
type VenueRow = { id: string; name: string; tagline: string; address: string; phone: string; whatsapp_number: string; map_url: string; instagram_url: string; gstin: string; settings: Record<string, unknown> }

function useVenue() {
  const me = useMe()
  const [v, setV] = useState<VenueRow | null>(null)
  const [orig, setOrig] = useState('')
  useEffect(() => { supabase.from('venues').select('*').eq('id', me.venue_id).single().then(({ data }) => { setV(data as VenueRow); setOrig(JSON.stringify(data)) }) }, [me.venue_id])
  return { v, setV, dirty: !!v && JSON.stringify(v) !== orig, markSaved: () => setOrig(JSON.stringify(v)) }
}

function VenueTab() {
  const toast = useToast(); const { reload } = useCatalog()
  const { v, setV, dirty, markSaved } = useVenue()
  const [busy, setBusy] = useState(false)
  if (!v) return <Skeleton className="h-96" />
  const set = (k: keyof VenueRow, val: string) => setV({ ...v, [k]: val })
  const setS = (k: string, val: unknown) => setV({ ...v, settings: { ...v.settings, [k]: val } })
  return (
    <div className="space-y-4">
      <Section title="Business details" sub="Shown on your booking site and in messages">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Business name"><input className="field" value={v.name ?? ''} onChange={(e) => set('name', e.target.value)} /></Field>
          <Field label="Tagline"><input className="field" value={v.tagline ?? ''} onChange={(e) => set('tagline', e.target.value)} /></Field>
          <Field label="Phone (shown to customers)"><input className="field" value={v.phone ?? ''} onChange={(e) => set('phone', e.target.value)} /></Field>
          <Field label="WhatsApp number" hint="With country code, digits only, e.g. 919812800143"><input className="field tabular" value={v.whatsapp_number ?? ''} onChange={(e) => set('whatsapp_number', e.target.value.replace(/\D/g, ''))} /></Field>
          <div className="sm:col-span-2"><Field label="Address"><input className="field" value={v.address ?? ''} onChange={(e) => set('address', e.target.value)} /></Field></div>
          <Field label="Google Maps link"><input className="field" value={v.map_url ?? ''} onChange={(e) => set('map_url', e.target.value)} /></Field>
          <Field label="Instagram link"><input className="field" value={v.instagram_url ?? ''} onChange={(e) => set('instagram_url', e.target.value)} /></Field>
          <Field label="GSTIN" hint="Optional, printed on receipts later"><input className="field uppercase" value={v.gstin ?? ''} onChange={(e) => set('gstin', e.target.value)} /></Field>
          <Field label="Google review link" hint="Sent after play to ask for a review"><input className="field" value={String(v.settings.review_url ?? '')} onChange={(e) => setS('review_url', e.target.value)} /></Field>
          <div className="sm:col-span-2"><Field label="About (home page)"><textarea className="field min-h-24" value={String(v.settings.about ?? '')} onChange={(e) => setS('about', e.target.value)} /></Field></div>
          <div className="sm:col-span-2"><Field label="Amenities" hint="Comma separated"><input className="field" value={((v.settings.amenities as string[]) ?? []).join(', ')} onChange={(e) => setS('amenities', e.target.value.split(',').map((x) => x.trim()).filter(Boolean))} /></Field></div>
        </div>
      </Section>
      <SaveBar dirty={dirty} busy={busy} onSave={async () => {
        setBusy(true)
        const { error } = await supabase.from('venues').update({ name: v.name, tagline: v.tagline, address: v.address, phone: v.phone, whatsapp_number: v.whatsapp_number, map_url: v.map_url, instagram_url: v.instagram_url, gstin: v.gstin, settings: v.settings }).eq('id', v.id)
        setBusy(false)
        if (error) toast(error.message, 'err'); else { toast('Saved'); markSaved(); reload() }
      }} />
    </div>
  )
}

/* ------------------------------------------------------------------ Policies */
type Tier = { hours_before: number; refund_percent: number }
function PoliciesTab() {
  const toast = useToast(); const { reload } = useCatalog()
  const { v, setV, dirty, markSaved } = useVenue()
  const [busy, setBusy] = useState(false)
  if (!v) return <Skeleton className="h-96" />
  const s = v.settings
  const num = (k: string, d: number) => Number(s[k] ?? d)
  const setS = (k: string, val: unknown) => setV({ ...v, settings: { ...s, [k]: val } })
  const tiers: Tier[] = (s.cancellation_policy as Tier[]) ?? [{ hours_before: 24, refund_percent: 100 }, { hours_before: 6, refund_percent: 50 }, { hours_before: 0, refund_percent: 0 }]
  const NumField = ({ k, d, label, hint, suffix }: { k: string; d: number; label: string; hint?: string; suffix: string }) => (
    <Field label={label} hint={hint}><div className="flex items-center gap-2"><input className="field tabular" type="number" min={0} value={num(k, d)} onChange={(e) => setS(k, Number(e.target.value))} /><span className="shrink-0 text-sm text-mist">{suffix}</span></div></Field>
  )
  return (
    <div className="space-y-4">
      <Section title="Payments" sub="How much customers pay online to confirm">
        <div className="grid gap-4 sm:grid-cols-2">
          <NumField k="advance_percent" d={100} label="Pay online to confirm" hint="100 = full payment. 30 = 30% advance, rest at venue." suffix="%" />
          <Field label="Payment mode" hint="Demo lets you test without real money">
            <select className="field" value={String(s.payment_mode ?? 'simulated')} onChange={(e) => setS('payment_mode', e.target.value)}>
              <option value="simulated">Demo (no real money)</option><option value="razorpay">Razorpay (live or test keys)</option>
            </select>
          </Field>
          <NumField k="hold_minutes" d={10} label="Hold a slot during checkout" suffix="minutes" />
          <NumField k="pay_link_hold_minutes" d={30} label="Hold a slot for a payment link" suffix="minutes" />
        </div>
      </Section>
      <Section title="Booking window">
        <div className="grid gap-4 sm:grid-cols-2">
          <NumField k="booking_window_days" d={14} label="Customers can book ahead" suffix="days" />
          <NumField k="min_lead_minutes" d={0} label="Stop online booking before start" suffix="minutes" />
        </div>
      </Section>
      <Section title="Cancellation and refunds" sub="Refund owed when a customer cancels, by how early they cancel">
        <div className="space-y-2">
          {tiers.map((t, i) => (
            <div key={i} className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-mist">If cancelled</span>
              <input className="field w-20 tabular" type="number" min={0} value={t.hours_before} onChange={(e) => setS('cancellation_policy', tiers.map((x, j) => j === i ? { ...x, hours_before: Number(e.target.value) } : x))} />
              <span className="text-mist">or more hours before, refund</span>
              <input className="field w-20 tabular" type="number" min={0} max={100} value={t.refund_percent} onChange={(e) => setS('cancellation_policy', tiers.map((x, j) => j === i ? { ...x, refund_percent: Number(e.target.value) } : x))} />
              <span className="text-mist">%</span>
              <button className="ml-auto grid size-9 place-items-center rounded-lg text-fog hover:bg-white/5 hover:text-ember-400" onClick={() => setS('cancellation_policy', tiers.filter((_, j) => j !== i))} aria-label="Remove rule"><Icon name="trash" className="size-4" /></button>
            </div>
          ))}
          <button className="btn btn-ghost btn-sm mt-2" onClick={() => setS('cancellation_policy', [...tiers, { hours_before: 0, refund_percent: 0 }])}><Icon name="plus" className="size-4" />Add rule</button>
        </div>
        <div className="mt-5 border-t border-line pt-4"><Toggle on={s.allow_customer_cancel !== false} onChange={(x) => setS('allow_customer_cancel', x)} label="Customers can cancel online themselves" /></div>
      </Section>
      <Section title="Automatic messages" sub="WhatsApp messages sent without anyone lifting a finger">
        <div className="grid gap-4 sm:grid-cols-2">
          <NumField k="reminder_minutes_before" d={120} label="Reminder before play" suffix="minutes" />
          <NumField k="review_request_minutes_after" d={60} label="Review request after play" hint="Only sent if a Google review link is set" suffix="minutes" />
          <div className="sm:col-span-2"><Field label="Owner alert numbers" hint="New bookings, cancellations and the nightly summary go here. Comma separated."><input className="field tabular" value={((s.owner_alert_phones as string[]) ?? []).join(', ')} onChange={(e) => setS('owner_alert_phones', e.target.value.split(',').map((x) => x.trim()).filter(Boolean))} /></Field></div>
        </div>
        <div className="mt-4"><Toggle on={s.daily_summary_enabled !== false} onChange={(x) => setS('daily_summary_enabled', x)} label="Send me a summary every night" /></div>
      </Section>
      <SaveBar dirty={dirty} busy={busy} onSave={async () => {
        setBusy(true)
        const { error } = await supabase.from('venues').update({ settings: v.settings }).eq('id', v.id)
        setBusy(false)
        if (error) toast(error.message, 'err'); else { toast('Rules updated'); markSaved(); reload() }
      }} />
    </div>
  )
}

/* ------------------------------------------------------------------ Sports & courts */
type SportRow = { id?: string; venue_id: string; name: string; slug: string; description: string; slot_minutes: number; min_slots: number; max_slots: number; default_price_paise: number; is_active: boolean; sort_order: number }
type CourtRow = { id?: string; venue_id: string; sport_id: string; name: string; surface: string; format: string; is_active: boolean; sort_order: number }

function SportsTab() {
  const me = useMe(); const toast = useToast(); const { reload } = useCatalog()
  const sports = useRows<SportRow>('sports', 'sort_order')
  const courts = useRows<CourtRow>('courts', 'sort_order')
  if (!sports.rows || !courts.rows) return <Skeleton className="h-96" />
  const upd = (i: number, p: Partial<SportRow>) => sports.setRows(sports.rows!.map((x, j) => (j === i ? { ...x, ...p } : x)))
  const updC = (_id: string | undefined, idx: number, p: Partial<CourtRow>) => courts.setRows(courts.rows!.map((x, j) => (j === idx ? { ...x, ...p } : x)))
  return (
    <div className="space-y-4">
      {sports.rows.map((s, i) => (
        <Section key={s.id ?? i} title={s.name || 'New sport'} action={<button className="btn btn-volt btn-sm" onClick={async () => {
          const slug = s.slug || s.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')
          if (await saveRow('sports', { ...s, slug }, toast)) {
            for (const c of courts.rows!.filter((c) => c.sport_id === s.id)) await saveRow('courts', c as unknown as Record<string, unknown>, toast)
            toast('Saved'); sports.load(); courts.load(); reload()
          }
        }}>Save</button>}>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Name"><input className="field" value={s.name} onChange={(e) => upd(i, { name: e.target.value })} /></Field>
            <Field label="Slot length"><select className="field" value={s.slot_minutes} onChange={(e) => upd(i, { slot_minutes: Number(e.target.value) })}>{[15, 30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} minutes</option>)}</select></Field>
            <Field label="Base price per slot" hint="Used when no pricing rule matches"><div className="flex items-center gap-2"><span className="text-mist">₹</span><input className="field tabular" value={rupees(s.default_price_paise)} onChange={(e) => upd(i, { default_price_paise: paise(e.target.value) })} /></div></Field>
            <Field label="Minimum slots per booking"><input className="field tabular" type="number" min={1} value={s.min_slots} onChange={(e) => upd(i, { min_slots: Number(e.target.value) })} /></Field>
            <Field label="Maximum slots per booking"><input className="field tabular" type="number" min={1} value={s.max_slots} onChange={(e) => upd(i, { max_slots: Number(e.target.value) })} /></Field>
            <div className="flex items-end"><Toggle on={s.is_active} onChange={(x) => upd(i, { is_active: x })} label="Bookable online" /></div>
            <div className="sm:col-span-3"><Field label="Description"><input className="field" value={s.description ?? ''} onChange={(e) => upd(i, { description: e.target.value })} /></Field></div>
          </div>
          {s.id && (
            <div className="mt-6">
              <div className="label">Courts</div>
              <div className="space-y-2">
                {courts.rows!.map((c, idx) => c.sport_id !== s.id ? null : (
                  <div key={c.id ?? idx} className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_1fr_auto]">
                    <input className="field" value={c.name} placeholder="Court name" onChange={(e) => updC(c.id, idx, { name: e.target.value })} />
                    <input className="field" value={c.surface ?? ''} placeholder="Surface" onChange={(e) => updC(c.id, idx, { surface: e.target.value })} />
                    <input className="field" value={c.format ?? ''} placeholder="Format (e.g. 8 vs 8)" onChange={(e) => updC(c.id, idx, { format: e.target.value })} />
                    <div className="flex items-center"><Toggle on={c.is_active} onChange={(x) => updC(c.id, idx, { is_active: x })} label="" /></div>
                  </div>
                ))}
              </div>
              <button className="btn btn-ghost btn-sm mt-3" onClick={() => courts.setRows([...courts.rows!, { venue_id: me.venue_id, sport_id: s.id!, name: `Court ${courts.rows!.filter((c) => c.sport_id === s.id).length + 1}`, surface: '', format: '', is_active: true, sort_order: 99 }])}><Icon name="plus" className="size-4" />Add court</button>
            </div>
          )}
        </Section>
      ))}
      <button className="btn btn-ghost" onClick={() => sports.setRows([...sports.rows!, { venue_id: me.venue_id, name: '', slug: '', description: '', slot_minutes: 60, min_slots: 1, max_slots: 4, default_price_paise: 0, is_active: false, sort_order: sports.rows!.length + 1 }])}><Icon name="plus" className="size-4" />Add a sport</button>
    </div>
  )
}

/* ------------------------------------------------------------------ Hours */
type HourRow = { id?: string; venue_id: string; court_id: string | null; weekday: number; opens_at: string; closes_at: string }
type Closure = { id?: string; venue_id: string; date: string; reason: string }
function HoursTab() {
  const me = useMe(); const toast = useToast()
  const hours = useRows<HourRow>('opening_hours', 'weekday')
  const closures = useRows<Closure>('closures', 'date')
  const [newDate, setNewDate] = useState(''); const [newReason, setNewReason] = useState('')
  if (!hours.rows || !closures.rows) return <Skeleton className="h-96" />
  const venueRows = hours.rows.filter((h) => !h.court_id)
  return (
    <div className="space-y-4">
      <Section title="Opening hours" sub="Slots are created inside these hours. Use 24:00 for midnight." action={<button className="btn btn-volt btn-sm" onClick={async () => {
        for (const h of venueRows) if (!(await saveRow('opening_hours', h as unknown as Record<string, unknown>, toast))) return
        toast('Hours saved'); hours.load()
      }}>Save</button>}>
        <div className="space-y-2">
          {DAYS.map((d, wd) => {
            const row = venueRows.find((h) => h.weekday === wd)
            const idx = hours.rows!.indexOf(row!)
            return (
              <div key={d} className="grid grid-cols-[3.5rem_1fr_1fr] items-center gap-2">
                <span className="text-sm font-semibold">{d}</span>
                {row ? <>
                  <input className="field tabular" value={row.opens_at.slice(0, 5)} onChange={(e) => hours.setRows(hours.rows!.map((x, j) => j === idx ? { ...x, opens_at: e.target.value } : x))} placeholder="05:00" />
                  <input className="field tabular" value={row.closes_at.slice(0, 5)} onChange={(e) => hours.setRows(hours.rows!.map((x, j) => j === idx ? { ...x, closes_at: e.target.value } : x))} placeholder="24:00" />
                </> : <button className="btn btn-ghost btn-sm col-span-2" onClick={() => hours.setRows([...hours.rows!, { venue_id: me.venue_id, court_id: null, weekday: wd, opens_at: '05:00', closes_at: '24:00' }])}>Closed · add hours</button>}
              </div>
            )
          })}
        </div>
      </Section>
      <Section title="Closed days" sub="Holidays and special closures. No slots are offered on these dates.">
        <div className="flex flex-wrap gap-2">
          <input className="field w-44" type="date" value={newDate} onChange={(e) => setNewDate(e.target.value)} />
          <input className="field flex-1" placeholder="Reason (e.g. Diwali)" value={newReason} onChange={(e) => setNewReason(e.target.value)} />
          <button className="btn btn-volt" disabled={!newDate} onClick={async () => { if (await saveRow('closures', { venue_id: me.venue_id, date: newDate, reason: newReason }, toast)) { setNewDate(''); setNewReason(''); closures.load() } }}>Add</button>
        </div>
        <div className="mt-4 space-y-2">
          {closures.rows.map((c) => (
            <div key={c.id} className="flex items-center justify-between rounded-xl border border-line px-4 py-2.5 text-sm">
              <span><span className="tabular font-semibold">{c.date}</span> <span className="text-mist">{c.reason}</span></span>
              <button className="text-fog hover:text-ember-400" onClick={async () => { await supabase.from('closures').delete().eq('id', c.id!); closures.load() }}><Icon name="trash" className="size-4" /></button>
            </div>
          ))}
        </div>
      </Section>
    </div>
  )
}

/* ------------------------------------------------------------------ Pricing */
type Rule = { id?: string; venue_id: string; sport_id: string; court_id: string | null; label: string; weekdays: number[]; start_time: string; end_time: string; price_paise: number; priority: number; is_active: boolean; date_from: string | null; date_to: string | null }
function PricingTab() {
  const me = useMe(); const toast = useToast(); const { data: cat, reload } = useCatalog()
  const rules = useRows<Rule>('price_rules', 'priority')
  if (!rules.rows || !cat) return <Skeleton className="h-96" />
  const upd = (i: number, p: Partial<Rule>) => rules.setRows(rules.rows!.map((x, j) => (j === i ? { ...x, ...p } : x)))
  return (
    <div className="space-y-4">
      <p className="text-sm text-mist">Each slot takes the price of the matching rule with the highest priority. Example: a "Weekend evening" rule at priority 10 beats "Standard" at priority 0.</p>
      {cat.sports.map((s) => (
        <Section key={s.id} title={s.name} sub={`Price per ${s.slot_minutes}-minute slot`}>
          <div className="space-y-3">
            {rules.rows!.map((r, i) => r.sport_id !== s.id ? null : (
              <div key={r.id ?? i} className={`rounded-2xl border p-4 transition ${r.is_active ? 'border-line bg-white/[0.02]' : 'border-dashed border-line opacity-60'}`}>
                <div className="grid gap-3 sm:grid-cols-[1.3fr_1fr_1fr_1fr_0.7fr]">
                  <Field label="Name"><input className="field" value={r.label} onChange={(e) => upd(i, { label: e.target.value })} /></Field>
                  <Field label="From"><input className="field tabular" value={r.start_time.slice(0, 5)} onChange={(e) => upd(i, { start_time: e.target.value })} /></Field>
                  <Field label="Until"><input className="field tabular" value={r.end_time.slice(0, 5)} onChange={(e) => upd(i, { end_time: e.target.value })} /></Field>
                  <Field label="Price (₹)"><input className="field tabular" value={rupees(r.price_paise)} onChange={(e) => upd(i, { price_paise: paise(e.target.value) })} /></Field>
                  <Field label="Priority"><input className="field tabular" type="number" value={r.priority} onChange={(e) => upd(i, { priority: Number(e.target.value) })} /></Field>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-1.5">
                  {DAYS.map((d, wd) => {
                    const on = r.weekdays.includes(wd)
                    return <button key={d} onClick={() => upd(i, { weekdays: on ? r.weekdays.filter((x) => x !== wd) : [...r.weekdays, wd].sort() })} className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition ${on ? 'bg-chalk text-ink-900' : 'bg-white/5 text-fog'}`}>{d}</button>
                  })}
                  {s.courts.length > 1 && (
                    <select className="field ml-2 w-auto py-1.5 text-sm" value={r.court_id ?? ''} onChange={(e) => upd(i, { court_id: e.target.value || null })}>
                      <option value="">All courts</option>{s.courts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                  )}
                  <div className="ml-auto flex items-center gap-2">
                    <Toggle on={r.is_active} onChange={(x) => upd(i, { is_active: x })} label="" />
                    {r.id && <button className="grid size-9 place-items-center rounded-lg text-fog hover:text-ember-400" onClick={async () => { await supabase.from('price_rules').delete().eq('id', r.id!); rules.load(); reload() }}><Icon name="trash" className="size-4" /></button>}
                    <button className="btn btn-volt btn-sm" onClick={async () => { if (await saveRow('price_rules', r as unknown as Record<string, unknown>, toast)) { toast(`${r.label} saved · ${inr(r.price_paise)}`); rules.load(); reload() } }}>Save</button>
                  </div>
                </div>
              </div>
            ))}
            <button className="btn btn-ghost btn-sm" onClick={() => rules.setRows([...rules.rows!, { venue_id: me.venue_id, sport_id: s.id, court_id: null, label: 'Peak evening', weekdays: [0, 6], start_time: '17:00', end_time: '24:00', price_paise: 0, priority: 10, is_active: true, date_from: null, date_to: null }])}><Icon name="plus" className="size-4" />Add price rule</button>
          </div>
        </Section>
      ))}
    </div>
  )
}

/* ------------------------------------------------------------------ Coupons */
type Coupon = { id?: string; venue_id: string; code: string; kind: 'percent' | 'flat'; value: number; max_discount_paise: number | null; min_amount_paise: number; per_customer_limit: number; usage_limit: number | null; is_active: boolean; valid_to: string | null }
function CouponsTab() {
  const me = useMe(); const toast = useToast()
  const c = useRows<Coupon>('coupons')
  if (!c.rows) return <Skeleton className="h-64" />
  const upd = (i: number, p: Partial<Coupon>) => c.setRows(c.rows!.map((x, j) => (j === i ? { ...x, ...p } : x)))
  return (
    <div className="space-y-3">
      {c.rows.map((r, i) => (
        <div key={r.id ?? i} className="card grid items-end gap-3 p-4 sm:grid-cols-[1fr_0.8fr_0.8fr_0.8fr_0.8fr_auto]">
          <Field label="Code"><input className="field uppercase tabular" value={r.code} onChange={(e) => upd(i, { code: e.target.value.toUpperCase() })} /></Field>
          <Field label="Type"><select className="field" value={r.kind} onChange={(e) => upd(i, { kind: e.target.value as Coupon['kind'] })}><option value="percent">% off</option><option value="flat">₹ off</option></select></Field>
          <Field label={r.kind === 'percent' ? 'Percent' : 'Amount (₹)'}><input className="field tabular" value={r.kind === 'percent' ? r.value : rupees(r.value)} onChange={(e) => upd(i, { value: r.kind === 'percent' ? Number(e.target.value) : paise(e.target.value) })} /></Field>
          <Field label="Max off (₹)"><input className="field tabular" value={r.max_discount_paise ? rupees(r.max_discount_paise) : ''} placeholder="No cap" onChange={(e) => upd(i, { max_discount_paise: e.target.value ? paise(e.target.value) : null })} /></Field>
          <Field label="Uses per person"><input className="field tabular" type="number" min={1} value={r.per_customer_limit} onChange={(e) => upd(i, { per_customer_limit: Number(e.target.value) })} /></Field>
          <div className="flex items-center gap-2 pb-1">
            <Toggle on={r.is_active} onChange={(x) => upd(i, { is_active: x })} label="" />
            <button className="btn btn-volt btn-sm" onClick={async () => { if (await saveRow('coupons', r as unknown as Record<string, unknown>, toast)) { toast('Code saved'); c.load() } }}>Save</button>
          </div>
        </div>
      ))}
      <button className="btn btn-ghost btn-sm" onClick={() => c.setRows([...c.rows!, { venue_id: me.venue_id, code: '', kind: 'percent', value: 10, max_discount_paise: null, min_amount_paise: 0, per_customer_limit: 1, usage_limit: null, is_active: true, valid_to: null }])}><Icon name="plus" className="size-4" />New promo code</button>
    </div>
  )
}

/* ------------------------------------------------------------------ Messages */
type Tpl = { id: string; event: string; body: string; meta_template_name: string | null; is_active: boolean }
const EVENTS: Record<string, string> = {
  booking_confirmed: 'Booking confirmed', payment_request: 'Payment link', reminder: 'Reminder before play', booking_cancelled: 'Booking cancelled',
  refund_processed: 'Refund processed', review_request: 'Review request', owner_new_booking: 'Owner: new booking', owner_cancellation: 'Owner: cancellation', owner_daily_summary: 'Owner: nightly summary',
}
const SAMPLE: Record<string, string> = { name: 'Rohit', ref: 'TU2612-0042', sport: 'Box Cricket', courts: 'Turf 1', date: 'Sat 12 Dec', time: '7:00 pm to 8:00 pm', total: '₹1,100', paid: '₹1,100', due: '₹0', amount_due_now: '₹1,100', refund: '₹1,100', venue: 'Third Umpire', venue_phone: '+91 98128 00143', map_url: 'https://maps.google.com/…', link: 'https://…/b/abc', review_url: 'https://g.page/r/…', customer_phone: '919812345678', source: 'web', bookings: '14', collected: '₹12,650', online: '₹9,900', counter: '₹2,750', cancelled: '1', tomorrow: '9', dues: '₹550' }
function MessagesTab() {
  const toast = useToast()
  const t = useRows<Tpl>('message_templates', 'event')
  const [sel, setSel] = useState(0)
  if (!t.rows) return <Skeleton className="h-96" />
  const r = t.rows[sel]
  const vars = r ? [...new Set([...r.body.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1]))] : []
  const preview = r ? r.body.replace(/\{\{(\w+)\}\}/g, (_, k) => SAMPLE[k] ?? `{{${k}}}`) : ''
  return (
    <div className="grid gap-4 lg:grid-cols-[16rem_1fr]">
      <div className="card h-fit p-2">
        {t.rows.map((x, i) => (
          <button key={x.id} onClick={() => setSel(i)} className={`flex w-full items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm transition ${i === sel ? 'bg-white/[0.07] text-chalk' : 'text-mist hover:bg-white/[0.03]'}`}>
            {EVENTS[x.event] ?? x.event}{!x.is_active && <span className="text-xs text-fog">off</span>}
          </button>
        ))}
      </div>
      {r && (
        <div className="grid gap-4 xl:grid-cols-2">
          <Section title={EVENTS[r.event] ?? r.event} action={<button className="btn btn-volt btn-sm" onClick={async () => { if (await saveRow('message_templates', { id: r.id, body: r.body, meta_template_name: r.meta_template_name || null, is_active: r.is_active }, toast)) toast('Message saved') }}>Save</button>}>
            <textarea className="field min-h-64 font-mono text-[0.85rem] leading-relaxed" value={r.body} onChange={(e) => t.setRows(t.rows!.map((x, i) => i === sel ? { ...x, body: e.target.value } : x))} />
            <div className="mt-3 flex flex-wrap gap-1.5">{Object.keys(SAMPLE).filter((k) => vars.includes(k) || ['name', 'date', 'time', 'link', 'venue'].includes(k)).map((k) => <button key={k} onClick={() => t.setRows(t.rows!.map((x, i) => i === sel ? { ...x, body: x.body + `{{${k}}}` } : x))} className="chip font-mono text-[0.7rem] text-mist hover:text-chalk">{`{{${k}}}`}</button>)}</div>
            <div className="mt-4 space-y-3 border-t border-line pt-4">
              <Toggle on={r.is_active} onChange={(x) => t.setRows(t.rows!.map((y, i) => i === sel ? { ...y, is_active: x } : y))} label="Send this message" />
              <Field label="Approved Meta template name" hint="Fill in once Meta approves this template. Until then it is sent as a normal message, which works when the customer has messaged you in the last 24 hours."><input className="field font-mono text-sm" value={r.meta_template_name ?? ''} onChange={(e) => t.setRows(t.rows!.map((x, i) => i === sel ? { ...x, meta_template_name: e.target.value } : x))} /></Field>
            </div>
          </Section>
          <div>
            <div className="label">Preview</div>
            <div className="rounded-[1.75rem] border border-line bg-[#0b141a] p-4 shadow-2xl">
              <div className="ml-auto max-w-[88%] whitespace-pre-wrap rounded-2xl rounded-tr-sm bg-[#005c4b] px-3.5 py-2.5 text-[0.9rem] leading-relaxed text-[#e9edef] shadow">
                {preview}
                <div className="mt-1 text-right text-[0.65rem] text-[#8696a0]">7:02 pm ✓✓</div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/* ------------------------------------------------------------------ Staff */
type StaffRow = { id?: string; venue_id: string; email: string; name: string; phone: string | null; role: 'owner' | 'manager' | 'front_desk'; is_active: boolean; user_id?: string | null }
function StaffTab() {
  const me = useMe(); const toast = useToast()
  const s = useRows<StaffRow>('staff')
  const [n, setN] = useState({ name: '', email: '', role: 'front_desk' as StaffRow['role'] })
  if (!s.rows) return <Skeleton className="h-64" />
  return (
    <div className="space-y-4">
      <Section title="Team" sub="Each person signs in at /admin with this email. Owners see everything; managers handle money and refunds; front desk runs the day.">
        <div className="space-y-2">
          {s.rows.map((r) => (
            <div key={r.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-line px-4 py-3">
              <span className="grid size-9 place-items-center rounded-full bg-white/5 text-sm font-semibold">{r.name.slice(0, 1)}</span>
              <div className="min-w-0 flex-1"><div className="font-semibold">{r.name}</div><div className="truncate text-xs text-fog">{r.email} · {r.user_id ? 'Signed in' : 'Invite pending'}</div></div>
              <select className="field w-auto py-1.5 text-sm" value={r.role} disabled={r.id === me.id} onChange={async (e) => { await supabase.from('staff').update({ role: e.target.value }).eq('id', r.id!); s.load() }}>
                <option value="owner">Owner</option><option value="manager">Manager</option><option value="front_desk">Front desk</option>
              </select>
              {r.id !== me.id && <Toggle on={r.is_active} onChange={async (x) => { await supabase.from('staff').update({ is_active: x }).eq('id', r.id!); s.load() }} label="" />}
            </div>
          ))}
        </div>
        <div className="mt-5 grid gap-2 border-t border-line pt-5 sm:grid-cols-[1fr_1.3fr_0.8fr_auto]">
          <input className="field" placeholder="Name" value={n.name} onChange={(e) => setN({ ...n, name: e.target.value })} />
          <input className="field" placeholder="Email" type="email" value={n.email} onChange={(e) => setN({ ...n, email: e.target.value })} />
          <select className="field" value={n.role} onChange={(e) => setN({ ...n, role: e.target.value as StaffRow['role'] })}><option value="front_desk">Front desk</option><option value="manager">Manager</option><option value="owner">Owner</option></select>
          <button className="btn btn-volt" disabled={!n.name || !n.email.includes('@')} onClick={async () => {
            if (await saveRow('staff', { venue_id: me.venue_id, name: n.name, email: n.email.toLowerCase(), role: n.role, is_active: true }, toast)) { toast(`${n.name} can now sign in`); setN({ name: '', email: '', role: 'front_desk' }); s.load() }
          }}>Add</button>
        </div>
      </Section>
    </div>
  )
}
