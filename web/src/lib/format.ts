export const TZ = 'Asia/Kolkata'

export function inr(paise: number | null | undefined, opts: { decimals?: boolean } = {}): string {
  const v = (paise ?? 0) / 100
  return '₹' + v.toLocaleString('en-IN', {
    minimumFractionDigits: opts.decimals && v % 1 ? 2 : 0,
    maximumFractionDigits: opts.decimals ? 2 : 0,
  })
}

const timeFmt = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, hour: 'numeric', minute: '2-digit', hour12: true })
export function time(iso: string | Date): string {
  return timeFmt.format(new Date(iso)).replace(' ', ' ').toLowerCase()
}

export function timeRange(a: string, b: string): string {
  return `${time(a)} – ${time(b)}`
}

const dayFmt = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' })
export function day(iso: string | Date): string {
  return dayFmt.format(new Date(iso))
}

const longDayFmt = new Intl.DateTimeFormat('en-IN', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' })
export function longDay(iso: string | Date): string {
  return longDayFmt.format(new Date(iso))
}

/** YYYY-MM-DD for "today + n" in venue time */
export function localDate(offsetDays = 0, from = new Date()): string {
  const d = new Date(from.getTime() + offsetDays * 86400000)
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

export function dateParts(ymd: string) {
  const d = new Date(ymd + 'T12:00:00+05:30')
  return {
    weekday: new Intl.DateTimeFormat('en-IN', { timeZone: TZ, weekday: 'short' }).format(d),
    day: new Intl.DateTimeFormat('en-IN', { timeZone: TZ, day: 'numeric' }).format(d),
    month: new Intl.DateTimeFormat('en-IN', { timeZone: TZ, month: 'short' }).format(d),
  }
}

/** Start of a local day as a Date (IST is a fixed +05:30). */
export function localDayStart(ymd: string): Date {
  return new Date(ymd + 'T00:00:00+05:30')
}

export function hourOf(iso: string): number {
  return Number(new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', hour12: false }).format(new Date(iso))) % 24
}

export function minutesBetween(a: string, b: string): number {
  return Math.round((new Date(b).getTime() - new Date(a).getTime()) / 60000)
}

export function durationLabel(mins: number): string {
  const h = Math.floor(mins / 60), m = mins % 60
  if (!h) return `${m} min`
  return m ? `${h} hr ${m} min` : `${h} hr${h > 1 ? 's' : ''}`
}

export function phoneDisplay(p?: string | null): string {
  if (!p) return ''
  const d = p.replace(/\D/g, '')
  if (d.length === 12 && d.startsWith('91')) return `+91 ${d.slice(2, 7)} ${d.slice(7)}`
  return '+' + d
}
