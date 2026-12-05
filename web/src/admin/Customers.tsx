import { useEffect, useMemo, useState } from 'react'
import { Empty, Icon, Sheet, Skeleton, useToast } from '../components/ui'
import { supabase } from '../lib/api'
import { day, inr, phoneDisplay } from '../lib/format'
import { PageHead, rank, useMe } from './AdminApp'

type Customer = {
  id: string; name: string | null; phone: string; booking_count: number; total_spend_paise: number; no_show_count: number
  last_booking_at: string | null; notes: string | null; tags: string[]; blocked: boolean; marketing_opt_in: boolean; created_at: string
}

export default function Customers() {
  const me = useMe()
  const toast = useToast()
  const [list, setList] = useState<Customer[] | null>(null)
  const [q, setQ] = useState('')
  const [sort, setSort] = useState<'recent' | 'spend' | 'visits'>('recent')
  const [open, setOpen] = useState<Customer | null>(null)
  const [notes, setNotes] = useState('')

  const load = () => supabase.from('customers').select('*').eq('venue_id', me.venue_id).order('created_at', { ascending: false }).limit(2000)
    .then(({ data, error }) => { if (error) toast(error.message, 'err'); setList((data as Customer[]) ?? []) })
  useEffect(() => { load() }, []) // eslint-disable-line react-hooks/exhaustive-deps

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase()
    const f = (list ?? []).filter((c) => !s || (c.name ?? '').toLowerCase().includes(s) || c.phone.includes(s.replace(/\D/g, '') || '~'))
    return f.sort((a, b) => sort === 'spend' ? b.total_spend_paise - a.total_spend_paise : sort === 'visits' ? b.booking_count - a.booking_count : (b.last_booking_at ?? b.created_at).localeCompare(a.last_booking_at ?? a.created_at))
  }, [list, q, sort])

  async function save(patch: Partial<Customer>) {
    if (!open) return
    const { error } = await supabase.from('customers').update(patch).eq('id', open.id)
    if (error) return toast(error.message, 'err')
    toast('Saved'); setOpen({ ...open, ...patch }); load()
  }

  return (
    <div>
      <PageHead title="Customers" sub={list ? `${list.length} people have booked with you` : ' '} />
      <div className="flex flex-wrap gap-2">
        <div className="relative min-w-60 flex-1">
          <Icon name="user" className="absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-fog" />
          <input className="field pl-10" placeholder="Search name or number" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        <div className="flex gap-1 rounded-2xl border border-line bg-white/[0.03] p-1">
          {(['recent', 'spend', 'visits'] as const).map((s) => <button key={s} onClick={() => setSort(s)} className={`rounded-xl px-3 py-2 text-sm font-semibold capitalize transition ${sort === s ? 'bg-chalk text-ink-900' : 'text-mist'}`}>{s === 'spend' ? 'Top spend' : s}</button>)}
        </div>
      </div>

      <div className="mt-4">
        {!list ? <Skeleton className="h-80" /> : shown.length === 0 ? <Empty icon="users" title="No customers yet" body="Everyone who books online or at the desk appears here automatically." /> : (
          <div className="card divide-y divide-line overflow-hidden">
            {shown.slice(0, 300).map((c) => (
              <button key={c.id} onClick={() => { setOpen(c); setNotes(c.notes ?? '') }} className="flex w-full items-center gap-4 px-4 py-3.5 text-left transition hover:bg-white/[0.03]">
                <span className="grid size-10 shrink-0 place-items-center rounded-full bg-white/5 text-sm font-semibold text-mist">{(c.name ?? '?').slice(0, 1).toUpperCase()}</span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 truncate font-semibold">{c.name || 'Guest'}{c.booking_count >= 5 && <span className="chip border-volt-400/30 bg-volt-400/10 py-0 text-[0.65rem] text-volt-300">Regular</span>}{c.blocked && <span className="chip border-ember-400/30 py-0 text-[0.65rem] text-ember-400">Blocked</span>}</div>
                  <div className="tabular text-xs text-fog">{phoneDisplay(c.phone)}</div>
                </div>
                <div className="hidden text-right sm:block"><div className="tabular text-sm">{c.booking_count} bookings</div><div className="text-xs text-fog">{c.last_booking_at ? `Last ${day(c.last_booking_at)}` : 'No completed bookings'}</div></div>
                <div className="tabular w-20 text-right font-semibold">{inr(c.total_spend_paise)}</div>
              </button>
            ))}
          </div>
        )}
      </div>

      <Sheet open={!!open} onClose={() => setOpen(null)} title={open?.name || 'Guest'}>
        {open && (
          <>
            <div className="tabular text-mist">{phoneDisplay(open.phone)}</div>
            <div className="mt-5 grid grid-cols-3 gap-2">
              <Stat k="Bookings" v={String(open.booking_count)} /><Stat k="Spent" v={inr(open.total_spend_paise)} /><Stat k="No-shows" v={String(open.no_show_count)} />
            </div>
            <div className="mt-4 flex gap-2">
              <a className="btn btn-ghost btn-sm" href={`tel:+${open.phone}`}><Icon name="phone" className="size-4" />Call</a>
              <a className="btn btn-ghost btn-sm" href={`https://wa.me/${open.phone}`} target="_blank" rel="noreferrer"><Icon name="whatsapp" className="size-4" />WhatsApp</a>
            </div>
            {rank(me.role) >= 2 && (
              <div className="mt-5 space-y-3">
                <label className="label" htmlFor="cn">Private note</label>
                <textarea id="cn" className="field min-h-24" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Team name, preferences, anything useful" />
                <div className="grid grid-cols-2 gap-2">
                  <button className="btn btn-ghost" onClick={() => save({ blocked: !open.blocked })}>{open.blocked ? 'Unblock' : 'Block online booking'}</button>
                  <button className="btn btn-volt" onClick={() => save({ notes })}>Save note</button>
                </div>
              </div>
            )}
          </>
        )}
      </Sheet>
    </div>
  )
}

function Stat({ k, v }: { k: string; v: string }) {
  return <div className="rounded-2xl border border-line bg-white/[0.03] p-3 text-center"><div className="tabular display text-xl">{v}</div><div className="text-xs text-fog">{k}</div></div>
}
