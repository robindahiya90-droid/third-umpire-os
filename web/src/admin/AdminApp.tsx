import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { NavLink, Route, Routes, Navigate } from 'react-router-dom'
import type { Session } from '@supabase/supabase-js'
import { Icon, Logo, Spinner, useToast } from '../components/ui'
import { errorText, rpc, supabase } from '../lib/api'
import Schedule from './Schedule'
import Dashboard from './Dashboard'
import Customers from './Customers'
import Settings from './Settings'

export type StaffMe = { id: string; name: string; role: 'owner' | 'manager' | 'front_desk'; venue_id: string }
const MeCtx = createContext<StaffMe | null>(null)
export const useMe = () => useContext(MeCtx)!
export const rank = (r: StaffMe['role']) => (r === 'owner' ? 3 : r === 'manager' ? 2 : 1)

export default function AdminApp() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [me, setMe] = useState<StaffMe | null | undefined>(undefined)
  const [setPw, setSetPw] = useState(() => /type=(recovery|invite|magiclink)/.test(location.hash))

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((e, s) => { setSession(s); if (e === 'PASSWORD_RECOVERY') setSetPw(true) })
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!session) { setMe(session === null ? null : undefined); return }
    rpc<StaffMe | null>('claim_staff').then(setMe).catch(() => setMe(null))
  }, [session])

  if (session === undefined || (session && me === undefined)) {
    return <div className="grid min-h-dvh place-items-center text-mist"><Spinner className="size-7" /></div>
  }
  if (!session) return <Login />
  if (setPw) return <SetPassword onDone={() => setSetPw(false)} />
  if (!me) return <NotStaff email={session.user.email} />

  return (
    <MeCtx.Provider value={me}>
      <Shell>
        <Routes>
          <Route index element={<Schedule />} />
          <Route path="dashboard" element={rank(me.role) >= 2 ? <Dashboard /> : <Navigate to="/admin" />} />
          <Route path="customers" element={<Customers />} />
          <Route path="settings/*" element={rank(me.role) >= 3 ? <Settings /> : <Navigate to="/admin" />} />
          <Route path="*" element={<Navigate to="/admin" />} />
        </Routes>
      </Shell>
    </MeCtx.Provider>
  )
}

function Shell({ children }: { children: ReactNode }) {
  const me = useMe()
  const items = [
    { to: '/admin', label: 'Today', icon: 'calendar', end: true, min: 1 },
    { to: '/admin/dashboard', label: 'Insights', icon: 'chart', min: 2 },
    { to: '/admin/customers', label: 'Customers', icon: 'users', min: 1 },
    { to: '/admin/settings', label: 'Settings', icon: 'settings', min: 3 },
  ].filter((i) => rank(me.role) >= i.min)
  return (
    <div className="min-h-dvh lg:pl-64">
      <aside className="fixed inset-y-0 left-0 z-40 hidden w-64 flex-col border-r border-line bg-ink-950/60 p-5 backdrop-blur-xl lg:flex">
        <Logo />
        <div className="mt-1 pl-[2.9rem] text-xs text-fog">Owner app</div>
        <nav className="mt-10 space-y-1">
          {items.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.end}
              className={({ isActive }) => `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${isActive ? 'bg-white/[0.07] text-chalk' : 'text-mist hover:bg-white/[0.04] hover:text-chalk'}`}>
              {({ isActive }) => <><Icon name={i.icon} className={`size-4.5 ${isActive ? 'text-volt-400' : ''}`} />{i.label}</>}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto rounded-2xl border border-line bg-white/[0.03] p-3">
          <div className="flex items-center gap-3">
            <span className="grid size-9 place-items-center rounded-full bg-iris-500/20 text-sm font-semibold text-iris-400">{me.name.slice(0, 1).toUpperCase()}</span>
            <div className="min-w-0 flex-1"><div className="truncate text-sm font-semibold">{me.name}</div><div className="text-xs capitalize text-fog">{me.role.replace('_', ' ')}</div></div>
            <button className="grid size-8 place-items-center rounded-lg text-fog transition hover:bg-white/5 hover:text-chalk" onClick={() => supabase.auth.signOut()} aria-label="Sign out"><Icon name="logout" className="size-4" /></button>
          </div>
        </div>
      </aside>
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-line bg-ink-900/80 px-4 backdrop-blur-xl lg:hidden">
        <Logo />
        <button className="grid size-9 place-items-center rounded-lg text-fog" onClick={() => supabase.auth.signOut()} aria-label="Sign out"><Icon name="logout" className="size-4.5" /></button>
      </header>
      <main className="mx-auto max-w-6xl px-4 pb-28 pt-6 sm:px-6 lg:px-10 lg:pb-12 lg:pt-10">{children}</main>
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-ink-900/90 backdrop-blur-xl safe-bottom lg:hidden">
        <div className="mx-auto grid max-w-md" style={{ gridTemplateColumns: `repeat(${items.length}, 1fr)` }}>
          {items.map((i) => (
            <NavLink key={i.to} to={i.to} end={i.end} className={({ isActive }) => `flex flex-col items-center gap-1 pt-2.5 text-[0.7rem] font-medium transition ${isActive ? 'text-volt-400' : 'text-fog'}`}>
              <Icon name={i.icon} className="size-5" />{i.label}
            </NavLink>
          ))}
        </div>
      </nav>
    </div>
  )
}

function Login() {
  const toast = useToast()
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true)
    try {
      const r = mode === 'in' ? await supabase.auth.signInWithPassword({ email, password }) : await supabase.auth.signUp({ email, password })
      if (r.error) throw r.error
      if (mode === 'up' && !r.data.session) toast('Check your email to confirm, then sign in', 'info')
    } catch (err) { toast(errorText(err), 'err') } finally { setBusy(false) }
  }
  return (
    <div className="grid min-h-dvh place-items-center px-5">
      <div className="w-full max-w-sm animate-rise">
        <Logo />
        <h1 className="display mt-10 text-4xl">{mode === 'in' ? 'Welcome back' : 'Create your login'}</h1>
        <p className="mt-2 text-mist">Owner and staff access to Third Umpire.</p>
        <form onSubmit={submit} className="mt-8 space-y-4">
          <div><label className="label" htmlFor="em">Email</label><input id="em" className="field" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></div>
          <div><label className="label" htmlFor="pw">Password</label><input id="pw" className="field" type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={mode === 'in' ? 'current-password' : 'new-password'} /></div>
          <button className="btn btn-volt w-full py-3.5" disabled={busy}>{busy ? <Spinner /> : mode === 'in' ? 'Sign in' : 'Create login'}</button>
        </form>
        <button className="mt-5 w-full text-center text-sm text-mist hover:text-chalk" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
          {mode === 'in' ? 'First time? Create your login' : 'Already have a login? Sign in'}
        </button>
      </div>
    </div>
  )
}

function SetPassword({ onDone }: { onDone: () => void }) {
  const toast = useToast()
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true)
    try {
      const r = await supabase.auth.updateUser({ password })
      if (r.error) throw r.error
      history.replaceState(null, '', location.pathname)
      toast('Password saved. You are signed in.'); onDone()
    } catch (err) { toast(errorText(err), 'err') } finally { setBusy(false) }
  }
  return (
    <div className="grid min-h-dvh place-items-center px-5">
      <div className="w-full max-w-sm animate-rise">
        <Logo />
        <h1 className="display mt-10 text-4xl">Set your password</h1>
        <p className="mt-2 text-mist">You will use this with your email to sign in to the owner app.</p>
        <form onSubmit={submit} className="mt-8 space-y-4">
          <div><label className="label" htmlFor="npw">New password</label><input id="npw" className="field" type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></div>
          <button className="btn btn-volt w-full py-3.5" disabled={busy}>{busy ? <Spinner /> : 'Save and continue'}</button>
        </form>
      </div>
    </div>
  )
}

function NotStaff({ email }: { email?: string }) {
  return (
    <div className="grid min-h-dvh place-items-center px-5 text-center">
      <div className="max-w-sm animate-rise">
        <span className="mx-auto grid size-14 place-items-center rounded-2xl bg-white/5 text-mist"><Icon name="shield" /></span>
        <h1 className="display mt-6 text-2xl">Waiting for access</h1>
        <p className="mt-2 text-mist">{email} is signed in but is not on the staff list yet. Ask the owner to add this email in Settings, then reload.</p>
        <div className="mt-6 flex justify-center gap-3">
          <button className="btn btn-ghost" onClick={() => location.reload()}>Reload</button>
          <button className="btn btn-ghost" onClick={() => supabase.auth.signOut()}>Sign out</button>
        </div>
      </div>
    </div>
  )
}

export function PageHead({ title, sub, actions }: { title: string; sub?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4 animate-rise">
      <div><h1 className="display text-3xl sm:text-4xl">{title}</h1>{sub && <p className="mt-1 text-mist">{sub}</p>}</div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}
