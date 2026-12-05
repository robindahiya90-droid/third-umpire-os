import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Icon, Logo, Skeleton } from '../components/ui'
import { rpc } from '../lib/api'
import { myBookings, useCatalog } from '../lib/catalog'
import { day, inr, localDate, time } from '../lib/format'
import type { Slot, Sport } from '../lib/types'

const AMENITY_ICON: Record<string, string> = {
  Floodlights: 'light', Parking: 'car', 'Free equipment': 'bat', Washrooms: 'drop', 'Changing room': 'user',
  'Drinking water': 'drop', Beverages: 'sparkle',
}

export function TopBar({ minimal = false }: { minimal?: boolean }) {
  const { data } = useCatalog()
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-ink-900/70 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-5">
        <Link to="/" aria-label="Third Umpire home"><Logo /></Link>
        {!minimal && (
          <nav className="flex items-center gap-2">
            {data?.venue.phone && (
              <a href={`tel:${data.venue.phone.replace(/\s/g, '')}`} className="btn btn-ghost btn-sm hidden sm:inline-flex"><Icon name="phone" className="size-4" />Call</a>
            )}
            <a href="#sports" className="btn btn-volt btn-sm">Book a slot</a>
          </nav>
        )}
      </div>
    </header>
  )
}

function NextSlots({ sports }: { sports: Sport[] }) {
  const [slots, setSlots] = useState<(Slot & { sport: Sport })[] | null>(null)
  useEffect(() => {
    let live = true
    ;(async () => {
      const out: (Slot & { sport: Sport })[] = []
      for (const off of [0, 1]) {
        const res = await Promise.all(sports.map((s) => rpc<Slot[]>('get_availability', { p_sport: s.id, p_date: localDate(off) }).then((r) => r.map((x) => ({ ...x, sport: s })))))
        out.push(...res.flat().filter((x) => x.status === 'available'))
        if (out.length >= 6) break
      }
      out.sort((a, b) => a.starts_at.localeCompare(b.starts_at))
      const seen = new Set<string>()
      if (live) setSlots(out.filter((s) => { const k = s.sport.id + s.starts_at; if (seen.has(k)) return false; seen.add(k); return true }).slice(0, 6))
    })().catch(() => live && setSlots([]))
    return () => { live = false }
  }, [sports])

  return (
    <div className="card relative overflow-hidden p-5 sm:p-6">
      <div className="pitch-lines absolute inset-0 opacity-60" />
      <div className="relative">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-sm font-semibold"><span className="relative flex size-2"><span className="absolute inline-flex size-full animate-ping rounded-full bg-mint-400 opacity-60" /><span className="relative inline-flex size-2 rounded-full bg-mint-400" /></span>Live availability</div>
          <span className="text-xs text-fog">Updated just now</span>
        </div>
        <div className="mt-4 grid gap-2">
          {!slots && Array.from({ length: 4 }).map((_, i) => <Skeleton key={i} className="h-14" />)}
          {slots?.length === 0 && <p className="py-6 text-center text-sm text-mist">Fully booked for now. Check other dates.</p>}
          {slots?.map((s, i) => (
            <Link key={s.sport.id + s.starts_at + s.court_id} to={`/book/${s.sport.slug}?date=${localDate(0) === new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(s.starts_at)) ? localDate(0) : localDate(1)}`}
              style={{ animationDelay: `${i * 60}ms` }}
              className="group animate-rise flex items-center justify-between rounded-2xl border border-line bg-ink-900/60 px-4 py-3 transition hover:border-volt-400/40 hover:bg-ink-800">
              <div className="flex items-center gap-3">
                <span className="grid size-9 place-items-center rounded-xl bg-white/5 text-volt-400"><Icon name={s.sport.slug.includes('cricket') ? 'bat' : 'paddle'} className="size-4.5" /></span>
                <div>
                  <div className="text-sm font-semibold">{s.sport.name}</div>
                  <div className="text-xs text-mist">{localDate(0) === new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(s.starts_at)) ? 'Today' : 'Tomorrow'} · {time(s.starts_at)}</div>
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="tabular text-sm font-semibold">{inr(s.price_paise)}</span>
                <Icon name="arrowRight" className="size-4 text-fog transition group-hover:translate-x-0.5 group-hover:text-volt-400" />
              </div>
            </Link>
          ))}
        </div>
      </div>
    </div>
  )
}

export default function Home() {
  const { data, error, reload } = useCatalog()
  const mine = myBookings.list().filter((b) => new Date(b.starts_at).getTime() > Date.now() - 3600_000).slice(0, 3)

  return (
    <div className="min-h-dvh">
      <TopBar />
      <main className="mx-auto max-w-6xl px-5">
        {/* Hero */}
        <section className="grid items-center gap-10 py-12 sm:py-20 lg:grid-cols-[1.1fr_0.9fr]">
          <div className="animate-rise">
            <div className="chip border-volt-400/25 bg-volt-400/10 text-volt-300"><Icon name="pin" className="size-3.5" />Sector 40, Panipat · Open 5 AM to midnight</div>
            <h1 className="display mt-6 text-[2.75rem] leading-[0.98] sm:text-7xl">
              Your game.<br /><span className="bg-gradient-to-r from-volt-300 via-volt-400 to-mint-400 bg-clip-text text-transparent">Under the lights.</span>
            </h1>
            <p className="mt-6 max-w-lg text-lg leading-relaxed text-mist">
              {data?.settings.about || 'Floodlit box cricket and pickleball in Panipat.'} Pick a slot, pay in seconds, and get your confirmation on WhatsApp.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <a href="#sports" className="btn btn-volt text-base">Book now<Icon name="arrowRight" className="size-4.5" /></a>
              {data?.venue.whatsapp_number && (
                <a href={`https://wa.me/${data.venue.whatsapp_number}`} target="_blank" rel="noreferrer" className="btn btn-ghost text-base"><Icon name="whatsapp" className="size-4.5" />WhatsApp us</a>
              )}
            </div>
            <div className="mt-10 flex flex-wrap gap-x-8 gap-y-3 text-sm text-mist">
              <span className="flex items-center gap-2"><Icon name="bolt" className="size-4 text-volt-400" />Instant confirmation</span>
              <span className="flex items-center gap-2"><Icon name="shield" className="size-4 text-volt-400" />Secure UPI &amp; card payments</span>
              <span className="flex items-center gap-2"><Icon name="light" className="size-4 text-volt-400" />Floodlit every night</span>
            </div>
          </div>
          <div className="animate-rise [animation-delay:120ms]">
            {data ? <NextSlots sports={data.sports} /> : <Skeleton className="h-96" />}
          </div>
        </section>

        {error && (
          <div className="card mb-8 flex items-center justify-between p-4 text-sm"><span>{error}</span><button className="btn btn-ghost btn-sm" onClick={reload}>Retry</button></div>
        )}

        {mine.length > 0 && (
          <section className="mb-12 animate-rise">
            <h2 className="eyebrow">Your bookings</h2>
            <div className="mt-3 flex gap-3 overflow-x-auto no-scrollbar">
              {mine.map((b) => (
                <Link key={b.token} to={`/b/${b.token}`} className="card flex min-w-60 items-center justify-between gap-4 px-4 py-3 transition hover:border-volt-400/40">
                  <div><div className="text-sm font-semibold">{b.sport}</div><div className="text-xs text-mist">{day(b.starts_at)} · {time(b.starts_at)}</div></div>
                  <Icon name="chevronRight" className="size-4 text-fog" />
                </Link>
              ))}
            </div>
          </section>
        )}

        {/* Sports */}
        <section id="sports" className="scroll-mt-24 pb-16">
          <div className="flex items-end justify-between">
            <div>
              <div className="eyebrow">Choose your game</div>
              <h2 className="display mt-2 text-3xl sm:text-4xl">What are you playing?</h2>
            </div>
          </div>
          <div className="mt-8 grid gap-5 md:grid-cols-2">
            {!data && [0, 1].map((i) => <Skeleton key={i} className="h-72" />)}
            {data?.sports.map((s, i) => (
              <Link key={s.id} to={`/book/${s.slug}`} style={{ animationDelay: `${i * 90}ms` }}
                className="group card grain relative animate-rise overflow-hidden p-7 transition duration-300 hover:-translate-y-1 hover:border-volt-400/40">
                <div className={`absolute -right-16 -top-16 size-64 rounded-full blur-3xl transition-opacity duration-500 group-hover:opacity-100 opacity-60 ${i % 2 ? 'bg-iris-500/25' : 'bg-volt-400/15'}`} />
                <div className="relative flex h-full flex-col">
                  <div className="flex items-start justify-between">
                    <span className="grid size-14 place-items-center rounded-2xl border border-line-strong bg-white/5 text-volt-400"><Icon name={s.slug.includes('cricket') ? 'bat' : 'paddle'} className="size-7" stroke={1.6} /></span>
                    <span className="chip text-mist">{s.courts.length} {s.courts.length === 1 ? 'court' : 'courts'}</span>
                  </div>
                  <h3 className="display mt-10 text-3xl">{s.name}</h3>
                  <p className="mt-2 text-mist">{s.description}</p>
                  <div className="mt-8 flex items-end justify-between">
                    <div>
                      <div className="text-xs uppercase tracking-wider text-fog">From</div>
                      <div className="tabular display text-2xl">{inr(s.from_price_paise ?? 0)}<span className="ml-1 font-sans text-sm font-medium text-mist">/ {s.slot_minutes} min</span></div>
                    </div>
                    <span className="btn btn-volt btn-sm transition group-hover:gap-3">Book<Icon name="arrowRight" className="size-4" /></span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>

        {/* Amenities */}
        {data?.settings.amenities && (
          <section className="pb-16">
            <div className="eyebrow">At the venue</div>
            <h2 className="display mt-2 text-3xl sm:text-4xl">Everything you need to just play</h2>
            <div className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-4">
              {data.settings.amenities.map((a) => (
                <div key={a} className="card flex items-center gap-3 px-4 py-4">
                  <span className="grid size-10 place-items-center rounded-xl bg-white/5 text-volt-400"><Icon name={AMENITY_ICON[a] || 'check'} className="size-5" /></span>
                  <span className="text-sm font-medium">{a}</span>
                </div>
              ))}
            </div>
          </section>
        )}

        {/* Visit */}
        {data && (
          <section className="pb-20">
            <div className="card grain relative overflow-hidden p-7 sm:p-10">
              <div className="absolute -bottom-24 -left-10 size-72 rounded-full bg-iris-500/20 blur-3xl" />
              <div className="relative grid gap-8 md:grid-cols-[1.2fr_1fr] md:items-center">
                <div>
                  <div className="eyebrow">Find us</div>
                  <h2 className="display mt-2 text-3xl">{data.venue.name}</h2>
                  <p className="mt-3 max-w-md text-mist">{data.venue.address}</p>
                </div>
                <div className="flex flex-wrap gap-3 md:justify-end">
                  {data.venue.map_url && <a className="btn btn-volt" href={data.venue.map_url} target="_blank" rel="noreferrer"><Icon name="pin" className="size-4.5" />Directions</a>}
                  {data.venue.phone && <a className="btn btn-ghost" href={`tel:${data.venue.phone.replace(/\s/g, '')}`}><Icon name="phone" className="size-4.5" />{data.venue.phone}</a>}
                  {data.venue.instagram_url && <a className="btn btn-ghost" href={data.venue.instagram_url} target="_blank" rel="noreferrer"><Icon name="instagram" className="size-4.5" />Instagram</a>}
                </div>
              </div>
            </div>
          </section>
        )}
      </main>
      <footer className="border-t border-line">
        <div className="mx-auto flex max-w-6xl flex-col gap-2 px-5 py-8 text-sm text-fog sm:flex-row sm:items-center sm:justify-between">
          <span>© {new Date().getFullYear()} Third Umpire, Panipat</span>
          <Link to="/admin" className="hover:text-mist">Staff login</Link>
        </div>
      </footer>
    </div>
  )
}
