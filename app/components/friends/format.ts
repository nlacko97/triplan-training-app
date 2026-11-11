import { formatDistance, formatDuration, formatPace } from '~/composables/useFormat'
import type { ApiFeedItem, SharedActivityFields } from '~~/shared/friends'

/** Display helpers for the friends timeline. Pure, so they can't leak anything the API didn't send. */

const DAY = 86_400_000
const WEEKDAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

function dayNumber(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  return Math.round(Date.UTC(y!, (m ?? 1) - 1, d ?? 1) / DAY)
}

/** "Today", "Yesterday", "Tue", or "7 Nov", relative to the viewer's local today. */
export function dayLabel(date: string, todayIso: string): string {
  const diff = dayNumber(todayIso) - dayNumber(date)
  if (diff === 0) return 'Today'
  if (diff === 1) return 'Yesterday'
  const [y, m, d] = date.split('-').map(Number)
  if (diff > 1 && diff < 7) return WEEKDAY[new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1)).getUTCDay()]!
  return `${d} ${MONTH[(m ?? 1) - 1]}`
}

/** "Today · morning". */
export function whenLabel(item: Pick<ApiFeedItem, 'date' | 'timeOfDay'>, todayIso: string): string {
  const day = dayLabel(item.date, todayIso)
  return item.timeOfDay ? `${day} · ${item.timeOfDay}` : day
}

/** Mon 9 Nov, for upcoming sessions. */
export function dateLabel(date: string): string {
  const [y, m, d] = date.split('-').map(Number)
  const wd = WEEKDAY[new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1)).getUTCDay()]!
  return `${wd} ${d} ${MONTH[(m ?? 1) - 1]}`
}

export type Stat = { label: string; value: string }

function speedPace(mps: number | null, sport: string): string | null {
  if (!mps || mps <= 0) return null
  if (sport === 'swim') return `${formatPace(100 / mps)} /100m`
  if (sport === 'run' || sport === 'other') return `${formatPace(1000 / mps)} /km`
  return `${(mps * 3.6).toFixed(1)} km/h`
}

/** The big number on a card, then up to three small ones. */
export function cardStats(item: SharedActivityFields): { big: { value: string; unit: string; label: string }; small: Stat[] } {
  const km = item.distanceM ? item.distanceM / 1000 : 0
  const time = formatDuration(item.movingTimeSec)
  const isSwim = item.sport === 'swim'
  const hasDist = km >= 0.1
  const big = hasDist
    ? isSwim
      ? { value: String(Math.round(item.distanceM!)), unit: 'm', label: 'Distance' }
      : { value: km < 10 ? km.toFixed(1) : String(Math.round(km * 10) / 10), unit: 'km', label: 'Distance' }
    : { value: time === '—' ? '—' : time, unit: '', label: 'Time' }
  const small: Stat[] = []
  if (hasDist && time !== '—') small.push({ label: 'Time', value: time })
  const pace = hasDist ? speedPace(item.avgSpeedMps, item.sport) : null
  if (pace) small.push({ label: item.sport === 'bike' ? 'Speed' : 'Pace', value: pace })
  if (item.elevationGainM && item.elevationGainM >= 10) small.push({ label: 'Climb', value: `${Math.round(item.elevationGainM)} m` })
  if (item.trainingLoad != null) small.push({ label: 'Load', value: String(Math.round(item.trainingLoad)) })
  return { big, small: small.slice(0, 4) }
}

export { formatDistance }

export function firstName(name: string): string {
  return name.trim().split(/\s+/)[0] || name
}

/** "Emma", "Emma and Tom", "Emma, Tom and 2 others". */
export function namesList(names: string[], max = 2): string {
  if (names.length <= max) return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : (names[0] ?? '')
  const rest = names.length - max
  return `${names.slice(0, max).join(', ')} and ${rest} other${rest === 1 ? '' : 's'}`
}

/* ───────────────────────── timeline v2 visuals ───────────────────────── */

/**
 * "Distance beads": the activity's real distance as a row of beads (1 km for
 * a run, 5 km for a ride, 100 m for a swim; time blocks for everything else).
 * The unit doubles until the row fits in `max` beads. The last bead can be partial.
 */
export function beads(item: Pick<ApiFeedItem, 'sport' | 'distanceM' | 'movingTimeSec'>, max = 40): {
  full: number
  partial: number
  unit: string
} | null {
  const base: Record<string, [number, (n: number) => string]> = {
    run: [1000, (n) => `${n / 1000} km`],
    bike: [5000, (n) => `${n / 1000} km`],
    swim: [100, (n) => `${n} m`],
    ski: [5000, (n) => `${n / 1000} km`],
  }
  const b = base[item.sport]
  let value: number
  let step: number
  let fmt: (n: number) => string
  if (b && item.distanceM && item.distanceM >= 50) {
    value = item.distanceM
    step = b[0]
    fmt = b[1]
  } else if (item.movingTimeSec && item.movingTimeSec >= 60) {
    value = item.movingTimeSec
    step = 600
    fmt = (n) => `${n / 60} min`
  } else return null
  while (value / step > max) step *= 2
  const n = value / step
  const full = Math.floor(n)
  const partial = Math.round((n - full) * 100) / 100
  return { full, partial: partial >= 0.05 ? partial : 0, unit: fmt(step) }
}

export type EffortBand = { key: 'easy' | 'steady' | 'tempo' | 'threshold' | 'max'; label: string; zone: number }

const BANDS: Array<Omit<EffortBand, 'zone'>> = [
  { key: 'easy', label: 'Easy' },
  { key: 'steady', label: 'Steady' },
  { key: 'tempo', label: 'Tempo' },
  { key: 'threshold', label: 'Threshold' },
  { key: 'max', label: 'All out' },
]

/**
 * Upper IF bound of Easy / Steady / Tempo / Threshold, per sport. Bike IF is
 * power (Coggan: endurance to ~0.75). Run and swim IF is pace, or HR when no
 * threshold pace is set, and sits higher for the same effort: intervals'
 * default pace zones put endurance (Z2) at 77.5–87.7 % of threshold.
 */
export const EFFORT_CUTS: Record<'bike' | 'pace', [number, number, number, number]> = {
  bike: [0.75, 0.85, 0.95, 1.05],
  pace: [0.8, 0.88, 0.94, 1.03],
}

export const EFFORT_GAUGE = { min: 0.5, max: 1.15 }

export function effortCuts(sport: string): [number, number, number, number] {
  return sport === 'bike' ? EFFORT_CUTS.bike : EFFORT_CUTS.pace
}

/** IF → a plain-words effort band, using that sport's cut-offs. */
export function effortBand(intensity: number | null | undefined, sport: string): EffortBand | null {
  if (intensity == null || !Number.isFinite(intensity) || intensity <= 0) return null
  const cuts = effortCuts(sport)
  const i = cuts.findIndex((c) => intensity < c)
  const idx = i === -1 ? 4 : i
  return { ...BANDS[idx]!, zone: idx + 1 }
}

/** Effort marker position (0–1) on the gauge. */
export function effortPosition(intensity: number): number {
  return Math.min(1, Math.max(0, (intensity - EFFORT_GAUGE.min) / (EFFORT_GAUGE.max - EFFORT_GAUGE.min)))
}

export type DayGroup = {
  date: string
  items: ApiFeedItem[]
  people: number
  movingSec: number
  bySport: Array<{ sport: string; sec: number }>
}

/** Feed items (newest first) → one group per day, with that day's totals. */
export function groupByDay(items: ApiFeedItem[]): DayGroup[] {
  const out: DayGroup[] = []
  for (const it of items) {
    let g = out.at(-1)
    if (!g || g.date !== it.date) {
      g = { date: it.date, items: [], people: 0, movingSec: 0, bySport: [] }
      out.push(g)
    }
    g.items.push(it)
  }
  for (const g of out) {
    g.people = new Set(g.items.map((i) => i.ownerId)).size
    const by = new Map<string, number>()
    for (const i of g.items) {
      g.movingSec += i.movingTimeSec ?? 0
      by.set(i.sport, (by.get(i.sport) ?? 0) + (i.movingTimeSec ?? 0))
    }
    g.bySport = [...by].map(([sport, sec]) => ({ sport, sec })).sort((a, b) => b.sec - a.sec)
  }
  return out
}

/** "Fri" + "6" + "Nov" for a day header. */
export function dayParts(date: string): { weekday: string; day: number; month: string } {
  const [y, m, d] = date.split('-').map(Number)
  return {
    weekday: WEEKDAY[new Date(Date.UTC(y!, (m ?? 1) - 1, d ?? 1)).getUTCDay()]!,
    day: d ?? 1,
    month: MONTH[(m ?? 1) - 1]!,
  }
}

/** "Today", "Yesterday", or null for older days (the header shows the date instead). */
export function relativeDay(date: string, todayIso: string): string | null {
  const diff = dayNumber(todayIso) - dayNumber(date)
  return diff === 0 ? 'Today' : diff === 1 ? 'Yesterday' : null
}

/** Short hours for tiles: "5h40", "45m", "0". */
export function shortHours(sec: number): string {
  if (!sec || sec < 60) return '0'
  const h = Math.floor(sec / 3600)
  const m = Math.round((sec % 3600) / 60)
  return h ? `${h}h${m ? String(m).padStart(2, '0') : ''}` : `${m}m`
}

export type TimelineEntry = { kind: 'solo'; item: ApiFeedItem } | { kind: 'together'; items: ApiFeedItem[] }

/**
 * One day's items → cards. Activities of one session (a detected pair, or the
 * same planned shared session) merge into a single "together" card, one
 * activity per athlete (a second row of the same athlete, e.g. a duplicate
 * upload, stays a solo card). Order follows the first activity of each group.
 */
export function clusterTogether(items: ApiFeedItem[]): TimelineEntry[] {
  const parent = items.map((_, i) => i)
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i]!)))
  const union = (a: number, b: number) => {
    const ra = find(a)
    const rb = find(b)
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb)
  }
  const index = new Map(items.map((it, i) => [it.workoutId, i]))
  items.forEach((it, i) => {
    for (const w of it.together?.partnerWorkoutIds ?? []) {
      const j = index.get(w)
      if (j !== undefined && items[j]!.sport === it.sport && items[j]!.ownerId !== it.ownerId) union(i, j)
    }
    const sid = it.together?.sharedSessionId
    if (sid != null) {
      items.forEach((other, j) => {
        if (j !== i && other.together?.sharedSessionId === sid && other.ownerId !== it.ownerId) union(i, j)
      })
    }
  })
  const groups = new Map<number, number[]>()
  items.forEach((_, i) => groups.set(find(i), [...(groups.get(find(i)) ?? []), i]))

  const out: TimelineEntry[] = []
  const placed = new Set<number>()
  const emitted = new Set<number>()
  items.forEach((_, i) => {
    if (placed.has(i)) return
    const root = find(i)
    const members = groups.get(root)!
    // One activity per athlete: keep the longest; the rest stay solo.
    const best = new Map<string, number>()
    for (const m of members) {
      const cur = best.get(items[m]!.ownerId)
      if (cur === undefined || (items[m]!.movingTimeSec ?? 0) > (items[cur]!.movingTimeSec ?? 0)) best.set(items[m]!.ownerId, m)
    }
    const keep = [...best.values()].sort((a, b) => a - b)
    if (keep.length > 1 && !emitted.has(root)) {
      emitted.add(root)
      keep.forEach((k) => placed.add(k))
      out.push({ kind: 'together', items: keep.map((k) => items[k]!) })
    }
    if (!placed.has(i)) {
      placed.add(i)
      out.push({ kind: 'solo', item: items[i]! })
    }
  })
  return out
}

/**
 * Which activities get a full card. The rest read as one line in a list, so
 * the timeline has rhythm instead of a wall of identical cards: sessions
 * done together, anything with a highlight, long or hard sessions, and my
 * own GPS sessions (they get route art).
 */
const DISTANCE_SPORTS = new Set(['swim', 'bike', 'run', 'ski'])

/** Highlights big enough to lift a session out of the list. Streaks and big days run for weeks, so they don't. */
function isBigHighlight(item: ApiFeedItem): boolean {
  return item.highlights.some((h) =>
    h.kind === 'tri' || h.kind === 'brick' || h.kind === 'comeback'
      ? true
      : (h.kind === 'longest' || h.kind === 'fastest' || h.kind === 'climb') && DISTANCE_SPORTS.has(item.sport),
  )
}

export function isFeature(item: ApiFeedItem): boolean {
  return (
    !!item.together ||
    item.hasRoute ||
    isBigHighlight(item) ||
    (DISTANCE_SPORTS.has(item.sport) && ((item.movingTimeSec ?? 0) >= 75 * 60 || (item.trainingLoad ?? 0) >= 80))
  )
}

export type TimelineBlock =
  | { kind: 'feature'; item: ApiFeedItem }
  | { kind: 'together'; items: ApiFeedItem[] }
  | { kind: 'list'; items: ApiFeedItem[] }

/** One day's cards → blocks; consecutive one-liners share a single list. */
export function buildBlocks(items: ApiFeedItem[]): TimelineBlock[] {
  const out: TimelineBlock[] = []
  for (const e of clusterTogether(items)) {
    if (e.kind === 'together') out.push({ kind: 'together', items: e.items })
    else if (isFeature(e.item)) out.push({ kind: 'feature', item: e.item })
    else {
      const last = out.at(-1)
      if (last?.kind === 'list') last.items.push(e.item)
      else out.push({ kind: 'list', items: [e.item] })
    }
  }
  return out
}

const PAST: Record<string, string> = { swim: 'swam', bike: 'rode', run: 'ran', ski: 'skied' }
const FOR_TIME: Record<string, string> = {
  strength: 'lifted for',
  climbing: 'climbed for',
  basketball: 'played ball for',
}

/** "ran 11.9 km" / "lifted for 1h 1m" / "trained for 45m": the verb part of a one-line sentence. */
export function activityPhrase(item: Pick<SharedActivityFields, 'sport' | 'distanceM' | 'movingTimeSec'>): { verb: string; what: string } {
  const verb = PAST[item.sport]
  if (verb && item.distanceM && item.distanceM >= 100) {
    const what = item.sport === 'swim' ? `${Math.round(item.distanceM).toLocaleString('en-GB')} m` : `${(item.distanceM / 1000).toFixed(1)} km`
    return { verb, what }
  }
  return { verb: FOR_TIME[item.sport] ?? 'trained for', what: formatDuration(item.movingTimeSec) }
}
