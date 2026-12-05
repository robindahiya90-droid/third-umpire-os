import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { rpc } from './api'
import type { Catalog } from './types'

type State = { data: Catalog | null; error: string | null; reload: () => void }
const Ctx = createContext<State>({ data: null, error: null, reload: () => {} })
export const useCatalog = () => useContext(Ctx)

export function CatalogProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Catalog | null>(() => {
    try { return JSON.parse(sessionStorage.getItem('tu-catalog') || 'null') } catch { return null }
  })
  const [error, setError] = useState<string | null>(null)
  const [n, setN] = useState(0)
  useEffect(() => {
    rpc<Catalog>('public_catalog', { p_slug: null })
      .then((c) => { setData(c); sessionStorage.setItem('tu-catalog', JSON.stringify(c)) })
      .catch(() => setError('Could not load the venue. Check your connection.'))
  }, [n])
  return <Ctx.Provider value={{ data, error, reload: () => setN((x) => x + 1) }}>{children}</Ctx.Provider>
}

/** Tokens of bookings made on this device, newest first. */
export const myBookings = {
  list(): { token: string; ref: string; starts_at: string; sport: string }[] {
    try { return JSON.parse(localStorage.getItem('tu-my-bookings') || '[]') } catch { return [] }
  },
  add(b: { token: string; ref: string; starts_at: string; sport: string }) {
    const l = myBookings.list().filter((x) => x.token !== b.token)
    localStorage.setItem('tu-my-bookings', JSON.stringify([b, ...l].slice(0, 20)))
  },
}

export const customerMemory = {
  get(): { name: string; phone: string } {
    try { return JSON.parse(localStorage.getItem('tu-me') || '{"name":"","phone":""}') } catch { return { name: '', phone: '' } }
  },
  set(v: { name: string; phone: string }) { localStorage.setItem('tu-me', JSON.stringify(v)) },
}
