import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { BookingStatus } from '../lib/types'

/* ---------------------------------------------------------------- Icons */
const PATHS: Record<string, ReactNode> = {
  arrowRight: <path d="M5 12h14m-6-6 6 6-6 6" />,
  arrowLeft: <path d="M19 12H5m6 6-6-6 6-6" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  x: <path d="M6 6l12 12M18 6 6 18" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  calendar: <><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /></>,
  pin: <><path d="M12 21s-7-6.2-7-11.5a7 7 0 1 1 14 0C19 14.8 12 21 12 21Z" /><circle cx="12" cy="9.5" r="2.5" /></>,
  phone: <path d="M5 4h3.5l1.8 4.5-2.3 1.5a11 11 0 0 0 6 6l1.5-2.3L20 15.5V19a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z" />,
  whatsapp: <><path d="M4 20l1.3-3.9A8 8 0 1 1 8 19.1L4 20Z" /><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1-1.5-2-1-1 1a3.5 3.5 0 0 1-2-2l1-1-1-2L9 9.5Z" /></>,
  instagram: <><rect x="4" y="4" width="16" height="16" rx="5" /><circle cx="12" cy="12" r="3.6" /><circle cx="17" cy="7" r="0.8" fill="currentColor" /></>,
  sparkle: <path d="M12 3v4m0 10v4M3 12h4m10 0h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6" />,
  bolt: <path d="M13 3 5 13.5h6L10 21l8-10.5h-6L13 3Z" />,
  shield: <><path d="M12 3 5 6v5.5c0 4.4 3 8.1 7 9.5 4-1.4 7-5.1 7-9.5V6l-7-3Z" /><path d="m9 12 2 2 4-4" /></>,
  light: <><path d="M9 18h6M10 21h4" /><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3Z" /></>,
  car: <><path d="M5 16V11l2-5h10l2 5v5" /><path d="M3.5 16h17v3h-17zM5 11h14" /><circle cx="8" cy="16" r="0.6" /><circle cx="16" cy="16" r="0.6" /></>,
  drop: <path d="M12 3s6 6.5 6 11a6 6 0 1 1-12 0c0-4.5 6-11 6-11Z" />,
  bat: <><path d="m14 4 6 6-9.5 9.5a2 2 0 0 1-2.8 0l-3.2-3.2a2 2 0 0 1 0-2.8L14 4Z" /><path d="M5 19l-2 2" /><circle cx="19" cy="18" r="2" /></>,
  paddle: <><ellipse cx="10" cy="9" rx="6" ry="6.5" /><path d="M14.5 13.5 20 19" /><circle cx="19" cy="5" r="1.6" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 20.5c1.5-4 4.5-6 8-6s6.5 2 8 6" /></>,
  users: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 19.5c1.2-3.4 3.6-5 6.5-5s5.3 1.6 6.5 5" /><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.7c1.6.7 2.8 2.3 3.5 4.8" /></>,
  grid: <><rect x="4" y="4" width="7" height="7" rx="2" /><rect x="13" y="4" width="7" height="7" rx="2" /><rect x="4" y="13" width="7" height="7" rx="2" /><rect x="13" y="13" width="7" height="7" rx="2" /></>,
  chart: <path d="M4 20V10m6 10V4m6 16v-7m4 7H3" />,
  settings: <><circle cx="12" cy="12" r="3" /><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  ban: <><circle cx="12" cy="12" r="9" /><path d="m5.6 5.6 12.8 12.8" /></>,
  cloud: <><path d="M7 18a4.5 4.5 0 0 1-.6-9 6 6 0 0 1 11.4 1.6A3.8 3.8 0 0 1 17.5 18H7Z" /><path d="m9 21 1-2m3 2 1-2" /></>,
  rupee: <path d="M7 5h10M7 9h10M10 5c3.5 0 5 1.5 5 4s-2 4-5 4H8l7 7" />,
  logout: <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 16l-4-4 4-4M6 12h10" />,
  chevronDown: <path d="m6 9 6 6 6-6" />,
  chevronRight: <path d="m9 6 6 6-6 6" />,
  chevronLeft: <path d="m15 6-6 6 6 6" />,
  copy: <><rect x="8" y="8" width="12" height="12" rx="2.5" /><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2" /></>,
  share: <><circle cx="18" cy="5.5" r="2.5" /><circle cx="6" cy="12" r="2.5" /><circle cx="18" cy="18.5" r="2.5" /><path d="m8.2 10.8 7.6-4M8.2 13.2l7.6 4" /></>,
  tag: <><path d="M3 12V4h8l10 10-8 8L3 12Z" /><circle cx="7.5" cy="8" r="1.4" /></>,
  message: <path d="M4 5h16v11H9l-5 4V5Z" />,
  trash: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13" />,
  edit: <path d="M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4" />,
  refresh: <path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v4h-4" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  home: <path d="M4 11 12 4l8 7v9h-5v-6H9v6H4v-9Z" />,
  wallet: <><path d="M4 7a2 2 0 0 1 2-2h12v4" /><path d="M4 7v11a2 2 0 0 0 2 2h14V9H6a2 2 0 0 1-2-2Z" /><circle cx="16" cy="14.5" r="1.2" /></>,
}

export function Icon({ name, className = 'size-5', stroke = 1.8 }: { name: keyof typeof PATHS | string; className?: string; stroke?: number }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      {PATHS[name] ?? null}
    </svg>
  )
}

/* ---------------------------------------------------------------- Brand */
export function Logo({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <span className="relative grid size-9 place-items-center rounded-xl bg-volt-400 text-ink-900 shadow-[0_8px_24px_-8px_rgb(212_255_58/0.6)]">
        <svg viewBox="0 0 24 24" className="size-5" fill="currentColor" aria-hidden="true">
          <rect x="6" y="6.5" width="2.2" height="12" rx="1.1" /><rect x="10.9" y="6.5" width="2.2" height="12" rx="1.1" /><rect x="15.8" y="6.5" width="2.2" height="12" rx="1.1" />
          <rect x="5.5" y="4.2" width="6.4" height="1.7" rx="0.85" /><rect x="12.1" y="4.2" width="6.4" height="1.7" rx="0.85" />
        </svg>
      </span>
      <span className="display text-[1.15rem] leading-none tracking-tight">Third Umpire</span>
    </span>
  )
}

export function Spinner({ className = 'size-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={`animate-spin ${className}`} aria-hidden="true">
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

export function Skeleton({ className = '' }: { className?: string }) {
  return <div className={`animate-pulse-soft rounded-xl bg-white/[0.06] ${className}`} />
}

/* ---------------------------------------------------------------- Status */
const STATUS: Record<BookingStatus, { label: string; cls: string }> = {
  held: { label: 'Awaiting payment', cls: 'text-volt-300 border-volt-400/30 bg-volt-400/10' },
  confirmed: { label: 'Confirmed', cls: 'text-mint-300 border-mint-400/30 bg-mint-400/10' },
  checked_in: { label: 'Checked in', cls: 'text-iris-400 border-iris-400/35 bg-iris-400/10' },
  completed: { label: 'Played', cls: 'text-mist border-line-strong bg-white/5' },
  cancelled: { label: 'Cancelled', cls: 'text-ember-400 border-ember-400/30 bg-ember-400/10' },
  no_show: { label: 'No-show', cls: 'text-ember-400 border-ember-400/30 bg-ember-400/10' },
  expired: { label: 'Expired', cls: 'text-fog border-line-strong bg-white/5' },
}
export function StatusBadge({ status }: { status: BookingStatus }) {
  const s = STATUS[status] ?? STATUS.expired
  return <span className={`chip ${s.cls}`}><span className="size-1.5 rounded-full bg-current" />{s.label}</span>
}

/* ---------------------------------------------------------------- Sheet / modal */
export function Sheet({ open, onClose, title, children, wide = false }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; wide?: boolean }) {
  const [mounted, setMounted] = useState(open)
  const [shown, setShown] = useState(false)
  useEffect(() => {
    if (open) {
      setMounted(true)
      const r = requestAnimationFrame(() => requestAnimationFrame(() => setShown(true)))
      return () => cancelAnimationFrame(r)
    }
    setShown(false)
    const t = setTimeout(() => setMounted(false), 320)
    return () => clearTimeout(t)
  }, [open])
  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = prev }
  }, [open, onClose])
  if (!mounted) return null
  return (
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true">
      <div onClick={onClose} className={`absolute inset-0 bg-black/60 backdrop-blur-sm transition-opacity duration-300 ${shown ? 'opacity-100' : 'opacity-0'}`} />
      <div className={`absolute inset-x-0 bottom-0 sm:inset-0 sm:grid sm:place-items-center sm:p-6 pointer-events-none`}>
        <div className={`pointer-events-auto relative w-full ${wide ? 'sm:max-w-2xl' : 'sm:max-w-md'} max-h-[92dvh] overflow-y-auto rounded-t-[1.75rem] sm:rounded-[1.75rem] border border-line-strong bg-ink-850/95 backdrop-blur-xl shadow-2xl
          transition-all duration-[380ms] ease-[cubic-bezier(0.2,0.9,0.2,1)] ${shown ? 'translate-y-0 opacity-100 sm:scale-100' : 'translate-y-full sm:translate-y-4 opacity-0 sm:scale-[0.97]'}`}>
          <div className="mx-auto mt-2.5 h-1 w-10 rounded-full bg-white/15 sm:hidden" />
          {title && (
            <div className="flex items-center justify-between gap-4 px-6 pt-5">
              <h2 className="display text-xl">{title}</h2>
              <button onClick={onClose} className="grid size-9 place-items-center rounded-full bg-white/5 text-mist hover:bg-white/10 hover:text-chalk transition" aria-label="Close"><Icon name="x" className="size-4.5" /></button>
            </div>
          )}
          <div className="px-6 pb-6 pt-4 safe-bottom">{children}</div>
        </div>
      </div>
    </div>
  )
}

/* ---------------------------------------------------------------- Toasts */
type Toast = { id: number; text: string; tone: 'ok' | 'err' | 'info' }
const ToastCtx = createContext<(text: string, tone?: Toast['tone']) => void>(() => {})
export const useToast = () => useContext(ToastCtx)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([])
  const id = useRef(0)
  const push = useCallback((text: string, tone: Toast['tone'] = 'ok') => {
    const t = { id: ++id.current, text, tone }
    setItems((x) => [...x, t])
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== t.id)), 3800)
  }, [])
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 top-3 z-[60] flex flex-col items-center gap-2 px-4">
        {items.map((t) => (
          <div key={t.id} className="pointer-events-auto animate-rise flex max-w-md items-center gap-3 rounded-2xl border border-line-strong bg-ink-800/95 px-4 py-3 text-sm shadow-2xl backdrop-blur-xl">
            <span className={`grid size-6 shrink-0 place-items-center rounded-full ${t.tone === 'err' ? 'bg-ember-500/20 text-ember-400' : t.tone === 'info' ? 'bg-iris-500/20 text-iris-400' : 'bg-mint-400/20 text-mint-400'}`}>
              <Icon name={t.tone === 'err' ? 'x' : 'check'} className="size-3.5" stroke={2.5} />
            </span>
            {t.text}
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  )
}

/* ---------------------------------------------------------------- Countdown */
export function useCountdown(until?: string | null) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!until) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [until])
  if (!until) return null
  const ms = Math.max(0, new Date(until).getTime() - now)
  return { ms, label: `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}` }
}

export function Empty({ icon = 'sparkle', title, body, action }: { icon?: string; title: string; body?: string; action?: ReactNode }) {
  return (
    <div className="card grid place-items-center gap-3 px-6 py-12 text-center">
      <span className="grid size-12 place-items-center rounded-2xl bg-white/5 text-mist"><Icon name={icon} /></span>
      <div className="display text-lg">{title}</div>
      {body && <p className="max-w-sm text-sm text-mist">{body}</p>}
      {action}
    </div>
  )
}
