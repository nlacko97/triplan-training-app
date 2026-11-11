/**
 * Pure helpers behind the friends timeline's extra context: per-activity
 * highlights ("Longest run in 6 weeks", "Brick day", "Day 5 in a row") and the
 * Squad pulse (everyone's week so far).
 *
 * PRIVACY: everything here works on `SharedActivityFields` that already went
 * through `projectActivity` (shared/friends.ts), so a highlight can only say
 * something about fields the owner already shares with the viewer.
 */
import type { Highlight, PulseBeat, PulsePerson, SharedActivityFields } from './friends'

export type HistoryRow = Pick<
  SharedActivityFields,
  'sport' | 'date' | 'timeOfDay' | 'movingTimeSec' | 'distanceM' | 'elevationGainM' | 'avgSpeedMps'
> & { id: number }

export const HIGHLIGHT_LOOKBACK_DAYS = 84

const DAY_MS = 86_400_000

export function dayNumber(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return Math.round(Date.UTC(y!, (m ?? 1) - 1, d ?? 1) / DAY_MS)
}

export function addDaysIso(iso: string, days: number): string {
  return new Date((dayNumber(iso) + days) * DAY_MS).toISOString().slice(0, 10)
}

/** Monday of the ISO week holding `iso`. */
export function weekStartIso(iso: string): string {
  const dow = new Date(dayNumber(iso) * DAY_MS).getUTCDay() // 0 = Sunday
  return addDaysIso(iso, -((dow + 6) % 7))
}

const TOD_RANK = { morning: 0, afternoon: 1, evening: 2 } as const
const DISTANCE_SPORTS = new Set(['swim', 'bike', 'run', 'ski'])
const NOUN: Record<string, string> = { swim: 'swim', bike: 'ride', run: 'run', ski: 'ski day' }
const noun = (sport: string) => NOUN[sport] ?? 'session'

/** Rows strictly before `item` (by date, then id within a day). */
function isBefore(a: HistoryRow, item: HistoryRow): boolean {
  return a.date < item.date || (a.date === item.date && a.id < item.id)
}

/** "in 5 weeks" / "in 12+ weeks", or null when the last bigger one is too recent to be news. */
function sinceLabel(item: HistoryRow, lastBetter: HistoryRow | undefined, minWeeks = 3): string | null {
  if (!lastBetter) return `in ${Math.round(HIGHLIGHT_LOOKBACK_DAYS / 7)}+ weeks`
  const weeks = Math.floor((dayNumber(item.date) - dayNumber(lastBetter.date)) / 7)
  return weeks >= minWeeks ? `in ${weeks} weeks` : null
}

const FASTEST_MIN_M: Record<string, number> = { run: 3000, swim: 400, bike: 20000 }

/**
 * Up to two highlights for `item`, best first. `history` is the same owner's
 * shared activities (any order; may include `item` itself), ideally covering
 * HIGHLIGHT_LOOKBACK_DAYS before it.
 */
export function highlightsFor(item: HistoryRow, history: HistoryRow[], max = 2): Highlight[] {
  const from = dayNumber(item.date) - HIGHLIGHT_LOOKBACK_DAYS
  const others = history.filter((h) => h.id !== item.id && dayNumber(h.date) >= from)
  const prior = others.filter((h) => isBefore(h, item))
  const sameSport = prior.filter((h) => h.sport === item.sport)
  const sameDay = [...others.filter((h) => h.date === item.date), item]
  const isLastOfDay = sameDay.every((h) => h.id <= item.id)
  const out: Highlight[] = []
  const push = (h: Highlight | null) => h && out.push(h)

  // A swim, a ride and a run on one day: the triathlete's hat-trick.
  const sportsToday = new Set(sameDay.map((h) => h.sport))
  const tri = isLastOfDay && ['swim', 'bike', 'run'].every((s) => sportsToday.has(s))
  if (tri) push({ kind: 'tri', label: 'Swim · bike · run day' })

  // Longest (distance for distance sports, time for the rest).
  const measure = (h: HistoryRow) =>
    DISTANCE_SPORTS.has(h.sport) ? (h.distanceM ?? 0) : (h.movingTimeSec ?? 0)
  const mine = measure(item)
  const minMeasure = DISTANCE_SPORTS.has(item.sport) ? (item.sport === 'swim' ? 1000 : 5000) : 45 * 60
  if (mine >= minMeasure && sameSport.length >= 3) {
    const better = sameSport.filter((h) => measure(h) >= mine).sort((a, b) => dayNumber(b.date) - dayNumber(a.date))[0]
    const since = sinceLabel(item, better)
    if (since) push({ kind: 'longest', label: `Longest ${noun(item.sport)} ${since}` })
  }

  // Fastest average pace / speed over a real distance.
  const minFast = FASTEST_MIN_M[item.sport]
  if (minFast && (item.distanceM ?? 0) >= minFast && item.avgSpeedMps) {
    const comparable = sameSport.filter((h) => (h.distanceM ?? 0) >= minFast && h.avgSpeedMps)
    if (comparable.length >= 4) {
      const better = comparable
        .filter((h) => h.avgSpeedMps! >= item.avgSpeedMps!)
        .sort((a, b) => dayNumber(b.date) - dayNumber(a.date))[0]
      const since = sinceLabel(item, better)
      const what = item.sport === 'bike' ? 'Fastest ride' : `Quickest ${noun(item.sport)} pace`
      if (since) push({ kind: 'fastest', label: `${what} ${since}` })
    }
  }

  // Biggest climb, any sport (watch ascent only, so it's real).
  const gain = item.elevationGainM ?? 0
  if (gain >= 300 && prior.length >= 3) {
    const better = prior.filter((h) => (h.elevationGainM ?? 0) >= gain).sort((a, b) => dayNumber(b.date) - dayNumber(a.date))[0]
    const since = sinceLabel(item, better)
    if (since) push({ kind: 'climb', label: `Biggest climb ${since}` })
  }

  // Brick: a run off the bike, same day.
  if (!tri && item.sport === 'run') {
    const rank = item.timeOfDay ? TOD_RANK[item.timeOfDay] : 3
    const bike = sameDay.find(
      (h) => h.sport === 'bike' && (h.timeOfDay ? TOD_RANK[h.timeOfDay] : 0) <= rank && (h.id < item.id || h.timeOfDay !== item.timeOfDay),
    )
    if (bike) push({ kind: 'brick', label: 'Brick: off the bike' })
  }

  // Back at it after a gap.
  const lastSame = sameSport.sort((a, b) => dayNumber(b.date) - dayNumber(a.date))[0]
  if (lastSame) {
    const gap = dayNumber(item.date) - dayNumber(lastSame.date)
    if (gap >= 21) push({ kind: 'comeback', label: `First ${noun(item.sport)} in ${Math.floor(gap / 7)} weeks` })
  }

  if (isLastOfDay) {
    // Streak of consecutive training days ending today.
    const days = new Set([...prior, item].map((h) => dayNumber(h.date)))
    let streak = 0
    for (let d = dayNumber(item.date); days.has(d); d--) streak++
    if (streak >= 4) push({ kind: 'streak', label: `Day ${streak} in a row` })

    const dayTotal = sameDay.reduce((s, h) => s + (h.movingTimeSec ?? 0), 0)
    if (sameDay.length > 1 && dayTotal >= 4 * 3600) {
      const h = Math.floor(dayTotal / 3600)
      const m = Math.round((dayTotal % 3600) / 60)
      push({ kind: 'bigday', label: `${h}h${m ? ` ${String(m).padStart(2, '0')}m` : ''} day` })
    }
  }

  return out.slice(0, max)
}

/* ───────────────────────── Squad pulse ───────────────────────── */

export type PulseRow = HistoryRow & { ownerId: string }

/**
 * Everyone's week so far. `ownerIds` lists every visible athlete (so a friend
 * with nothing yet still gets a "quiet so far" tile); the viewer comes first,
 * then the most recently active.
 */
export function buildPulse(
  rows: PulseRow[],
  ownerIds: string[],
  viewerId: string,
  today: string,
): { weekStart: string; people: PulsePerson[]; beats: PulseBeat[]; total: { sessions: number; movingSec: number; distanceM: number; bySport: Record<string, number>; activeDays: number } } {
  const weekStart = weekStartIso(today)
  const start = dayNumber(weekStart)
  const end = dayNumber(today)
  const byOwner = new Map<string, PulsePerson>()
  for (const id of ownerIds) {
    byOwner.set(id, {
      id,
      mine: id === viewerId,
      sessions: 0,
      movingSec: 0,
      distanceM: 0,
      bySport: {},
      days: Array.from({ length: 7 }, () => []),
      lastDate: null,
    })
  }
  const total = { sessions: 0, movingSec: 0, distanceM: 0, bySport: {} as Record<string, number>, activeDays: 0 }
  const active = new Set<number>()
  const beats: PulseBeat[] = []
  for (const r of rows) {
    const d = dayNumber(r.date)
    const p = byOwner.get(r.ownerId)
    if (!p || d < start || d > end) continue
    const sec = r.movingTimeSec ?? 0
    p.sessions++
    p.movingSec += sec
    p.distanceM += r.distanceM ?? 0
    p.bySport[r.sport] = (p.bySport[r.sport] ?? 0) + sec
    const day = p.days[d - start]!
    if (!day.includes(r.sport)) day.push(r.sport)
    if (!p.lastDate || r.date > p.lastDate) p.lastDate = r.date
    total.sessions++
    total.movingSec += sec
    total.distanceM += r.distanceM ?? 0
    total.bySport[r.sport] = (total.bySport[r.sport] ?? 0) + sec
    active.add(d)
    beats.push({ ownerId: r.ownerId, day: d - start, timeOfDay: r.timeOfDay, sport: r.sport, movingSec: sec })
  }
  const tod = { morning: 0, afternoon: 1, evening: 2 } as const
  beats.sort((a, b) => a.day - b.day || (a.timeOfDay ? tod[a.timeOfDay] : 1) - (b.timeOfDay ? tod[b.timeOfDay] : 1))
  total.activeDays = active.size
  const people = [...byOwner.values()].sort((a, b) => {
    if (a.mine !== b.mine) return a.mine ? -1 : 1
    return (b.lastDate ?? '').localeCompare(a.lastDate ?? '') || b.movingSec - a.movingSec
  })
  return { weekStart, people, beats, total }
}
