/** Minutes → "45 min", "1h 16m", "2h". Used across the Home cards. */
export function fmtMinutes(min: number): string {
  const m = Math.round(min)
  if (m < 60) return `${m} min`
  const h = Math.floor(m / 60)
  const r = m % 60
  return r === 0 ? `${h}h` : `${h}h ${r}m`
}

/** Hours with one decimal, dropping ".0": 14.7, 3, 0.5. */
export function fmtHours(min: number): string {
  const h = Math.round((min / 60) * 10) / 10
  return Number.isInteger(h) ? String(h) : h.toFixed(1)
}

/** One row of the Home "For you" list (`HomeInbox`). */
export type InboxItem = {
  key: string
  to: string
  title: string
  detail?: string | null
  tone: 'accent' | 'positive' | 'warn' | 'ink'
  icon: 'draft' | 'coach' | 'threshold' | 'feel' | 'profile' | 'friends'
}

/** One day of the Home week strip (`HomeWeekCard`). */
export type WeekDayItem = { sport: string; state: 'done' | 'planned' | 'missed' | 'skipped' }
export type WeekDay = { iso: string; letter: string; dayNum: number; isToday: boolean; items: WeekDayItem[] }
