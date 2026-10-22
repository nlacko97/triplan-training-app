/**
 * Pure PR-wall math. No DB / network — everything is passed in so it can be
 * unit-tested (tests/unit/records.test.ts).
 *
 * Windows:
 *   - all-time   everything we (or intervals.icu) know about
 *   - season     calendar year to date in the athlete's timezone
 *   - progression the last 8 calendar quarters (current one clipped to today)
 *
 * Badges (per card, all about the *season* best):
 *   - 'all-time'       the season best is also the all-time best (a PR this year)
 *   - 'new-this-week'  the season best was set in the current Mon–Sun week
 *   - 'season-best'    the season best was set in the last 28 days but isn't
 *                      an all-time PR (fresh form, worth calling out)
 */
import type { SportType } from '../sync/normalize'
import type { CurveResponse, PaceCurve, PowerCurve } from './intervalsCurves'
import { rangeCurveId } from './intervalsCurves'
import type { RecordBadge, RecordCard, RecordPoint, RecordValue } from './types'

// ─── Inputs ──────────────────────────────────────────────────────────────────

export type WorkoutLite = {
  id: number
  externalId: string
  date: string // YYYY-MM-DD local
  sport: SportType
  title: string | null
  distanceM: number | null
  movingTimeSec: number | null
  durationSec: number | null
  trainingLoad: number | null
  weightedAvgPower: number | null
  estimatedFtp: number | null
}

export type Range = { label: string; from: string; to: string }

export type RecordsContext = {
  today: string
  season: Range
  week: { from: string; to: string }
  quarters: Range[]
}

// ─── Dates ───────────────────────────────────────────────────────────────────

function parse(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`)
}
function fmt(d: Date): string {
  return d.toISOString().slice(0, 10)
}
export function addDaysIso(iso: string, days: number): string {
  const d = parse(iso)
  d.setUTCDate(d.getUTCDate() + days)
  return fmt(d)
}
export function mondayOf(iso: string): string {
  const d = parse(iso)
  const dow = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() - (dow - 1))
  return fmt(d)
}
function daysBetween(a: string, b: string): number {
  return Math.round((parse(b).getTime() - parse(a).getTime()) / 86_400_000)
}

/** The `n` calendar quarters ending with the one containing `today` (clipped to today). */
export function lastQuarters(today: string, n = 8): Range[] {
  const t = parse(today)
  let y = t.getUTCFullYear()
  let q = Math.floor(t.getUTCMonth() / 3)
  const out: Range[] = []
  for (let i = 0; i < n; i++) {
    const from = fmt(new Date(Date.UTC(y, q * 3, 1)))
    const end = fmt(new Date(Date.UTC(y, q * 3 + 3, 0)))
    out.unshift({ label: `Q${q + 1} '${String(y).slice(2)}`, from, to: end > today ? today : end })
    q -= 1
    if (q < 0) {
      q = 3
      y -= 1
    }
  }
  return out
}

export function buildContext(today: string): RecordsContext {
  const year = today.slice(0, 4)
  const weekFrom = mondayOf(today)
  return {
    today,
    season: { label: year, from: `${year}-01-01`, to: today },
    week: { from: weekFrom, to: addDaysIso(weekFrom, 6) },
    quarters: lastQuarters(today, 8),
  }
}

// ─── Comparison helpers ──────────────────────────────────────────────────────

type Better = 'higher' | 'lower'

function isBetter(a: number, b: number, better: Better): boolean {
  return better === 'higher' ? a > b : a < b
}

function pickBest(vals: Array<RecordValue | null>, better: Better): RecordValue | null {
  let best: RecordValue | null = null
  for (const v of vals) if (v && (!best || isBetter(v.value, best.value, better))) best = v
  return best
}

function sameValue(a: number, b: number): boolean {
  return Math.abs(a - b) <= Math.max(1e-6, Math.abs(b) * 1e-4)
}

export function computeBadges(
  allTime: RecordValue | null,
  season: RecordValue | null,
  ctx: RecordsContext,
): RecordBadge[] {
  if (!season) return []
  const badges: RecordBadge[] = []
  const isAllTime = !!allTime && sameValue(season.value, allTime.value)
  if (isAllTime) badges.push('all-time')
  if (season.date && season.date >= ctx.week.from && season.date <= ctx.week.to) badges.push('new-this-week')
  if (!isAllTime && season.date && daysBetween(season.date, ctx.today) <= 28) badges.push('season-best')
  return badges
}

// ─── Curves ──────────────────────────────────────────────────────────────────

export type CurveLookup = {
  /** Our DB row id per intervals external id (live rows only). */
  liveIdByExternal: Map<string, number>
  /** External ids the user deleted (tombstoned) — their bests are ignored. */
  tombstoned: Set<string>
}

type AnyCurve = PowerCurve | PaceCurve

function curveXs(c: AnyCurve): number[] {
  return 'secs' in c ? c.secs : c.distance
}

/**
 * Value of `curve` at x = `target` (exact grid point, ±0.5). Returns null when
 * the grid has no such point, the value fails `plausible`, or the effort came
 * from a tombstoned activity.
 */
export function curvePoint(
  resp: CurveResponse<AnyCurve>,
  curveId: string,
  target: number,
  lookup: CurveLookup,
  plausible: (v: number) => boolean,
): RecordValue | null {
  const curve = resp.list.find((c) => c.id === curveId)
  if (!curve) return null
  const xs = curveXs(curve)
  const i = xs.findIndex((x) => Math.abs(x - target) < 0.5)
  if (i === -1) return null
  const v = curve.values[i]
  if (typeof v !== 'number' || !Number.isFinite(v) || v <= 0 || !plausible(v)) return null
  const ext = curve.activity_id?.[i] ?? null
  if (ext && lookup.tombstoned.has(ext)) return null
  const act = ext ? resp.activities[ext] : undefined
  return {
    value: v,
    date: act?.start_date_local ? act.start_date_local.slice(0, 10) : null,
    activityId: ext && lookup.liveIdByExternal.has(ext) ? ext : null,
    activityName: act?.name ?? null,
  }
}

/** The curve ids to request for a context: all-time, season, and each quarter. */
export function curveIdsFor(ctx: RecordsContext): string[] {
  return [
    'all',
    rangeCurveId(ctx.season.from, ctx.season.to),
    ...ctx.quarters.map((q) => rangeCurveId(q.from, q.to)),
  ]
}

export function curveRecord(
  resp: CurveResponse<AnyCurve>,
  target: number,
  better: Better,
  ctx: RecordsContext,
  lookup: CurveLookup,
  plausible: (v: number) => boolean,
): { allTime: RecordValue | null; season: RecordValue | null; progression: RecordPoint[] } {
  const progression = ctx.quarters.map((q) => ({
    label: q.label,
    from: q.from,
    value: curvePoint(resp, rangeCurveId(q.from, q.to), target, lookup, plausible)?.value ?? null,
  }))
  const quarterVals = ctx.quarters.map((q) => curvePoint(resp, rangeCurveId(q.from, q.to), target, lookup, plausible))
  // Each curve window only reports its single winner, so when the season
  // winner is rejected (implausible / tombstoned) the quarters inside the
  // season still surface the genuine best underneath it.
  const season = pickBest(
    [
      curvePoint(resp, rangeCurveId(ctx.season.from, ctx.season.to), target, lookup, plausible),
      ...quarterVals.filter((_, i) => ctx.quarters[i]!.from >= ctx.season.from),
    ],
    better,
  )
  // If the all-time point was rejected (tombstoned / implausible), the best of
  // the narrower windows is the best we can still vouch for.
  const allTime = pickBest(
    [curvePoint(resp, 'all', target, lookup, plausible), season, ...quarterVals],
    better,
  )
  return { allTime, season, progression }
}

// ─── Activity-level records ──────────────────────────────────────────────────

function inRange(date: string, r: { from: string; to: string }): boolean {
  return date >= r.from && date <= r.to
}

function toValue(w: WorkoutLite, value: number): RecordValue {
  return { value, date: w.date, activityId: w.externalId, activityName: w.title }
}

/** Best per-activity value (null `valueOf` = activity doesn't qualify). */
export function activityRecord(
  rows: WorkoutLite[],
  valueOf: (w: WorkoutLite) => number | null,
  better: Better,
  ctx: RecordsContext,
): { allTime: RecordValue | null; season: RecordValue | null; progression: RecordPoint[] } {
  const scored: Array<{ w: WorkoutLite; v: number }> = []
  for (const w of rows) {
    const v = valueOf(w)
    if (v !== null && Number.isFinite(v) && v > 0) scored.push({ w, v })
  }
  const bestIn = (r?: { from: string; to: string }) =>
    pickBest(
      scored.filter((s) => !r || inRange(s.w.date, r)).map((s) => toValue(s.w, s.v)),
      better,
    )
  return {
    allTime: bestIn(),
    season: bestIn(ctx.season),
    progression: ctx.quarters.map((q) => ({ label: q.label, from: q.from, value: bestIn(q)?.value ?? null })),
  }
}

/**
 * Whole-activity time over `targetM`, for activities whose distance is within
 * [target, target × 1.06] — i.e. the session *was* that distance. Scaled to the
 * exact distance. Null otherwise.
 */
export function wholeActivityTime(sport: SportType, targetM: number) {
  return (w: WorkoutLite): number | null => {
    if (w.sport !== sport || !w.distanceM || !w.movingTimeSec) return null
    if (w.distanceM < targetM * 0.995 || w.distanceM > targetM * 1.06) return null
    return (w.movingTimeSec * targetM) / w.distanceM
  }
}

// ─── Weekly volume ───────────────────────────────────────────────────────────

export type WeekAgg = { weekStart: string; seconds: number; load: number }

/** Sports that count toward "biggest week" — a ski trip isn't a training block. */
const VOLUME_SPORTS = new Set<SportType>(['swim', 'bike', 'run'])

export function weeklyTotals(rows: WorkoutLite[]): WeekAgg[] {
  const byWeek = new Map<string, WeekAgg>()
  for (const w of rows) {
    if (!VOLUME_SPORTS.has(w.sport)) continue
    const wk = mondayOf(w.date)
    const agg = byWeek.get(wk) ?? { weekStart: wk, seconds: 0, load: 0 }
    agg.seconds += w.movingTimeSec ?? w.durationSec ?? 0
    agg.load += w.trainingLoad ?? 0
    byWeek.set(wk, agg)
  }
  return [...byWeek.values()].sort((a, b) => a.weekStart.localeCompare(b.weekStart))
}

export function weeklyRecord(
  weeks: WeekAgg[],
  pick: (w: WeekAgg) => number,
  ctx: RecordsContext,
): { allTime: RecordValue | null; season: RecordValue | null; progression: RecordPoint[] } {
  const val = (w: WeekAgg): RecordValue => ({ value: pick(w), date: w.weekStart, activityId: null, activityName: null })
  const bestIn = (r?: { from: string; to: string }) =>
    pickBest(
      weeks.filter((w) => pick(w) > 0 && (!r || inRange(w.weekStart, r))).map(val),
      'higher',
    )
  return {
    allTime: bestIn(),
    season: bestIn(ctx.season),
    progression: ctx.quarters.map((q) => ({ label: q.label, from: q.from, value: bestIn(q)?.value ?? null })),
  }
}

// ─── Streaks ─────────────────────────────────────────────────────────────────

export type Streak = { from: string; to: string; days: number }

/** Maximal runs of consecutive calendar days with ≥1 activity. */
export function streaks(dates: string[]): Streak[] {
  const uniq = [...new Set(dates)].sort()
  const out: Streak[] = []
  for (const d of uniq) {
    const last = out[out.length - 1]
    if (last && addDaysIso(last.to, 1) === d) {
      last.to = d
      last.days += 1
    } else out.push({ from: d, to: d, days: 1 })
  }
  return out
}

/** Longest streak inside `r` (runs are clipped to the window). */
export function longestStreakIn(runs: Streak[], r?: { from: string; to: string }): RecordValue | null {
  let best: RecordValue | null = null
  for (const s of runs) {
    const from = r && s.from < r.from ? r.from : s.from
    const to = r && s.to > r.to ? r.to : s.to
    if (from > to) continue
    const days = daysBetween(from, to) + 1
    if (!best || days > best.value) best = { value: days, date: to, activityId: null, activityName: null }
  }
  return best
}

// ─── Fitness (CTL) ───────────────────────────────────────────────────────────

/**
 * Drops one-day CTL spikes (bad intervals.icu syncs, e.g. race-day values that
 * jump and fall straight back). CTL physically moves < ~10/day.
 */
export function despikeCtl(points: Array<{ date: string; ctl: number }>, maxJump = 10) {
  // Only interior points can be judged: a spike jumps away from BOTH neighbours.
  return points.filter((p, i) => {
    const prev = points[i - 1]
    const next = points[i + 1]
    if (!prev || !next) return true
    return !(Math.abs(p.ctl - prev.ctl) > maxJump && Math.abs(p.ctl - next.ctl) > maxJump)
  })
}

export function ctlRecord(
  points: Array<{ date: string; ctl: number }>,
  ctx: RecordsContext,
): { allTime: RecordValue | null; season: RecordValue | null; progression: RecordPoint[] } {
  const clean = despikeCtl(points)
  const bestIn = (r?: { from: string; to: string }) =>
    pickBest(
      clean
        .filter((p) => p.ctl > 0 && (!r || inRange(p.date, r)))
        .map((p) => ({ value: Math.round(p.ctl * 10) / 10, date: p.date, activityId: null, activityName: null })),
      'higher',
    )
  return {
    allTime: bestIn(),
    season: bestIn(ctx.season),
    progression: ctx.quarters.map((q) => ({ label: q.label, from: q.from, value: bestIn(q)?.value ?? null })),
  }
}

// ─── Plausibility guards ─────────────────────────────────────────────────────

/** intervals.icu pool-swim pace curves contain lap-split artefacts (e.g. 100 m
 *  in 14 s). Anything faster than 1:05/100 m is treated as noise. */
/**
 * Swim pace curves are polluted by pool-length miscounts and GPS jumps in open
 * water (e.g. "100 m in 1:08" for a 1:52/100 m CSS swimmer). With a stored CSS
 * we reject anything much faster than threshold: sprints can beat CSS by ~35 s
 * per 100 m, 400 m+ efforts by ~25 s. Without CSS, a generic 1:05/100 m floor.
 */
export const plausibleSwim = (targetM: number, cssSecPer100?: number | null) => (sec: number) => {
  const per100 = (sec / targetM) * 100
  if (per100 < 65) return false
  if (cssSecPer100 && cssSecPer100 > 0) return per100 >= cssSecPer100 - (targetM <= 100 ? 35 : 25)
  return true
}
/** Faster than 2:30/km is GPS noise for anyone but elites. */
export const plausibleRun = (targetM: number) => (sec: number) => (sec / targetM) * 1000 >= 150
export const plausiblePower = (w: number) => w < 2500

export function finalizeCard(
  base: Omit<RecordCard, 'badges' | 'allTime' | 'season' | 'progression'>,
  r: { allTime: RecordValue | null; season: RecordValue | null; progression: RecordPoint[] },
  ctx: RecordsContext,
): RecordCard {
  return { ...base, ...r, badges: computeBadges(r.allTime, r.season, ctx) }
}

// ─── Exact power refinement ──────────────────────────────────────────────────
//
// intervals.icu truncates curve values to whole watts, so two efforts of
// 248.8 W and 248.7 W both read "248" and the older one wins the tie — the
// athlete never sees the new PR. We recompute the exact rolling best from the
// power stream for the handful of rides that won any curve window, then
// re-pick the winners on exact values.

/**
 * Best mean power over any `secs`-long window. Samples are placed on a 1 Hz
 * grid by their `time` offset and gaps count as 0 W — the same convention
 * intervals.icu uses (verified: 248.8 W here vs 248 truncated there).
 */
export function bestRollingPower(watts: Array<number | null>, time: number[], secs: number): number | null {
  if (!watts.length || watts.length !== time.length) return null
  const n = Math.floor(time[time.length - 1]!) + 1
  if (n < secs) return null
  const grid = new Float64Array(n)
  for (let i = 0; i < watts.length; i++) {
    const t = Math.floor(time[i]!)
    const w = watts[i]
    if (t >= 0 && t < n && typeof w === 'number' && Number.isFinite(w) && w > 0) grid[t] = w
  }
  let sum = 0
  let best = 0
  for (let i = 0; i < n; i++) {
    sum += grid[i]!
    if (i >= secs) sum -= grid[i - secs]!
    if (i >= secs - 1) best = Math.max(best, sum / secs)
  }
  return best > 0 ? best : null
}

/** Distinct activity ids that won `target` in any of the response's curves. */
export function curveWinners(resp: CurveResponse<PowerCurve>, target: number): string[] {
  const out = new Set<string>()
  for (const c of resp.list) {
    const i = c.secs.findIndex((x) => Math.abs(x - target) < 0.5)
    const id = i >= 0 ? c.activity_id?.[i] : undefined
    if (id) out.add(id)
  }
  return [...out]
}

export type ExactEffort = { externalId: string; date: string; name: string | null; watts: number }

/**
 * Re-pick all-time / season bests from exact efforts. A later effort wins a
 * tie on the rounded value, so a fresh equal-best is credited to the new ride.
 * Falls back to the curve record when no exact efforts are available.
 */
export function refineWithExact(
  curve: { allTime: RecordValue | null; season: RecordValue | null; progression: RecordPoint[] },
  efforts: ExactEffort[],
  ctx: RecordsContext,
): { allTime: RecordValue | null; season: RecordValue | null; progression: RecordPoint[] } {
  if (!efforts.length) return curve
  const best = (list: ExactEffort[]) =>
    list.reduce<ExactEffort | null>((b, e) => {
      if (!b) return e
      const eb = Math.round(e.watts)
      const bb = Math.round(b.watts)
      return eb > bb || (eb === bb && e.date > b.date) ? e : b
    }, null)
  const toValue = (e: ExactEffort | null): RecordValue | null =>
    e ? { value: Math.round(e.watts), date: e.date, activityId: e.externalId, activityName: e.name } : null
  const pick = (exact: RecordValue | null, fallback: RecordValue | null) =>
    !exact ? fallback : !fallback || exact.value >= fallback.value ? exact : fallback
  const allTime = pick(toValue(best(efforts)), curve.allTime)
  const season = pick(toValue(best(efforts.filter((e) => inRange(e.date, ctx.season)))), curve.season)
  return { allTime, season, progression: curve.progression }
}
