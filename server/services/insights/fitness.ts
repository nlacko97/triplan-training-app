import { and, asc, eq, gte, lte, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { addDays, isoDate, parseISO } from '../plan/date'
import type { Activity } from '../sync/normalize'

/**
 * Single source of truth for the daily fitness (CTL) / fatigue (ATL) / form
 * (TSB) series. Every surface — Stats hero + form chart, training-status band,
 * race progress, Home — reads this so the numbers agree.
 *
 * Resolution order per day:
 *   1. intervals.icu wellness `ctl`/`atl` (end-of-day values from the same
 *      engine the athlete sees on intervals.icu)
 *   2. intervals.icu per-activity `icu_ctl`/`icu_atl` (identical for every
 *      activity on a day, so order doesn't matter)
 *   3. EWMA rolled forward from the previous day using that day's load —
 *      seeded from the first intervals value, never from 0, unless there is no
 *      intervals value at all in the window. Then (Garmin-only athletes) the
 *      caller passes `seed` from loadColdStartSeed(): the EWMA of the load
 *      history before the window, so a short window doesn't start at CTL 0.
 *
 * Days after the last real data point are decayed to the end date (projection)
 * so the curve doesn't look frozen when the athlete rests.
 *
 * Wellness fields are read defensively: `ctl`/`atl`/`rampRate` only appear in
 * the normalized payload after a resync.
 */

export const TAU_CTL_DAYS = 42
export const TAU_ATL_DAYS = 7
/** Extra history fetched before the requested window so the series can seed
 *  from a real intervals value instead of a cold-start 0. */
export const FITNESS_SEED_LOOKBACK_DAYS = 42
/** Load history behind a cold-start seed: after 6τ the 0 start has decayed to 0.25% of CTL. */
export const COLD_START_LOOKBACK_DAYS = 6 * TAU_CTL_DAYS

const CTL_DECAY = Math.exp(-1 / TAU_CTL_DAYS)
const ATL_DECAY = Math.exp(-1 / TAU_ATL_DAYS)

export type FitnessSource = 'wellness' | 'activity' | 'computed'

export type FitnessPoint = {
  date: string
  ctl: number
  atl: number
  tsb: number
  /** Sum of activity training load that day. */
  load: number
  /** intervals.icu ramp rate when provided by wellness, else null. */
  rampRate: number | null
  source: FitnessSource
  /** True for days after the last real data point (pure decay). */
  isProjection: boolean
}

export type FitnessAnchor = { ctl: number; atl: number; rampRate?: number | null }

export type FitnessInputs = {
  dailyLoad: Map<string, number>
  wellnessAnchors: Map<string, FitnessAnchor>
  activityAnchors: Map<string, FitnessAnchor>
}

const round1 = (v: number) => Math.round(v * 10) / 10

function num(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v)
  return null
}

/** Build the per-day maps from already-fetched rows. */
export function fitnessInputsFromRows(
  activities: Array<Pick<Activity, 'date' | 'trainingLoad' | 'ctl' | 'atl'>>,
  wellness: Array<{ date: string; payload: Record<string, unknown> | null | undefined }>,
): FitnessInputs {
  const dailyLoad = new Map<string, number>()
  const activityAnchors = new Map<string, FitnessAnchor>()
  for (const a of activities) {
    if (!a.date) continue
    dailyLoad.set(a.date, (dailyLoad.get(a.date) ?? 0) + (num(a.trainingLoad) ?? 0))
    const ctl = num(a.ctl)
    const atl = num(a.atl)
    if (ctl !== null && atl !== null) activityAnchors.set(a.date, { ctl, atl })
  }
  const wellnessAnchors = new Map<string, FitnessAnchor>()
  for (const w of wellness) {
    const p = w.payload ?? {}
    const ctl = num(p.ctl)
    const atl = num(p.atl)
    if (ctl === null || atl === null) continue
    wellnessAnchors.set(w.date.slice(0, 10), { ctl, atl, rampRate: num(p.rampRate) })
  }
  return { dailyLoad, wellnessAnchors, activityAnchors }
}

export function hasFitnessAnchors(inputs: FitnessInputs): boolean {
  return inputs.wellnessAnchors.size > 0 || inputs.activityAnchors.size > 0
}

/**
 * Pure series builder. Returns one point per day from `startDate` to `endDate`
 * inclusive (gap-free) — except days before the first intervals value when one
 * exists later in the window: those can't be known without a cold-start seed,
 * so they're omitted. Callers fetch a lookback so this is rarely visible.
 */
export function buildFitnessSeries(args: {
  startDate: string
  endDate: string
  inputs: FitnessInputs
  /** End-of-day CTL/ATL of the day before `startDate`; replaces the cold-start 0 when there are no anchors. */
  seed?: FitnessAnchor | null
}): FitnessPoint[] {
  const { startDate, endDate, inputs } = args
  if (startDate > endDate) return []

  const hasAnyAnchor = hasFitnessAnchors(inputs)
  let lastDataDate: string | null = null
  for (const d of [
    ...inputs.wellnessAnchors.keys(),
    ...inputs.activityAnchors.keys(),
    ...[...inputs.dailyLoad.entries()].filter(([, v]) => v > 0).map(([k]) => k),
  ]) {
    if (d <= endDate && (lastDataDate === null || d > lastDataDate)) lastDataDate = d
  }

  // No intervals values anywhere → EWMA from the seed, or from 0 (last resort).
  let ctl: number | null = hasAnyAnchor ? null : (args.seed?.ctl ?? 0)
  let atl: number | null = hasAnyAnchor ? null : (args.seed?.atl ?? 0)

  const out: FitnessPoint[] = []
  let cursor = parseISO(startDate)
  const guard = 3 * 366
  for (let i = 0; i < guard; i++) {
    const date = isoDate(cursor)
    if (date > endDate) break
    const load = inputs.dailyLoad.get(date) ?? 0
    const w = inputs.wellnessAnchors.get(date)
    const a = inputs.activityAnchors.get(date)
    let source: FitnessSource
    if (w) {
      ctl = w.ctl
      atl = w.atl
      source = 'wellness'
    } else if (a) {
      ctl = a.ctl
      atl = a.atl
      source = 'activity'
    } else if (ctl !== null && atl !== null) {
      ctl = ctl * CTL_DECAY + load * (1 - CTL_DECAY)
      atl = atl * ATL_DECAY + load * (1 - ATL_DECAY)
      source = 'computed'
    } else {
      cursor = addDays(cursor, 1)
      continue
    }
    out.push({
      date,
      ctl: round1(ctl),
      atl: round1(atl),
      tsb: round1(ctl - atl),
      load: Math.round(load),
      rampRate: w?.rampRate ?? null,
      source,
      isProjection: lastDataDate === null || date > lastDataDate,
    })
    cursor = addDays(cursor, 1)
  }
  return out
}

/**
 * Project an existing series point forward with a per-day load model (used by
 * race projections). Excludes the seed day itself.
 */
export function projectFitness(args: {
  seed: { date: string; ctl: number; atl: number }
  endDate: string
  loadForDate: (date: string) => number
}): FitnessPoint[] {
  let ctl = args.seed.ctl
  let atl = args.seed.atl
  const out: FitnessPoint[] = []
  let cursor = addDays(parseISO(args.seed.date), 1)
  for (let i = 0; i < 3 * 366; i++) {
    const date = isoDate(cursor)
    if (date > args.endDate) break
    const load = args.loadForDate(date)
    ctl = ctl * CTL_DECAY + load * (1 - CTL_DECAY)
    atl = atl * ATL_DECAY + load * (1 - ATL_DECAY)
    out.push({
      date,
      ctl: round1(ctl),
      atl: round1(atl),
      tsb: round1(ctl - atl),
      load: Math.round(load),
      rampRate: null,
      source: 'computed',
      isProjection: true,
    })
    cursor = addDays(cursor, 1)
  }
  return out
}

/**
 * DB-backed loader: fetches live (non-tombstoned) activities and wellness from
 * `from − lookback` to `to`, builds the series and trims it to [from, to].
 */
export async function loadFitnessSeries(
  userId: string,
  from: string,
  to: string,
): Promise<FitnessPoint[]> {
  const db = useDb()
  const fetchFrom = isoDate(addDays(parseISO(from), -FITNESS_SEED_LOOKBACK_DAYS))
  const [activityRows, wellnessRows] = await Promise.all([
    db.query.intervalsIcuWorkouts.findMany({
      where: and(
        userLiveWorkouts(userId),
        gte(schema.intervalsIcuWorkouts.workoutDate, fetchFrom),
        lte(schema.intervalsIcuWorkouts.workoutDate, to),
      ),
      orderBy: [asc(schema.intervalsIcuWorkouts.workoutDate)],
    }),
    db.query.intervalsIcuWellness.findMany({
      where: and(
        eq(schema.intervalsIcuWellness.userId, userId),
        gte(schema.intervalsIcuWellness.entryDate, fetchFrom),
        lte(schema.intervalsIcuWellness.entryDate, to),
      ),
      orderBy: [asc(schema.intervalsIcuWellness.entryDate)],
    }),
  ])
  const inputs = fitnessInputsFromRows(
    activityRows.map((r) => r.payload as unknown as Activity),
    wellnessRows.map((r) => ({ date: r.entryDate, payload: r.payload })),
  )
  const seed = hasFitnessAnchors(inputs) ? null : await loadColdStartSeed(userId, fetchFrom)
  return buildFitnessSeries({ startDate: fetchFrom, endDate: to, inputs, seed }).filter(
    (p) => p.date >= from,
  )
}

/**
 * Seed for a series starting `startDate` when the athlete has no intervals
 * ctl/atl (Garmin direct): the EWMA of the COLD_START_LOOKBACK_DAYS of load
 * before it, as of the end of the previous day. Null when there is no earlier
 * load (a new athlete really does start at 0). Callers only need it when
 * `hasFitnessAnchors(inputs)` is false.
 */
export async function loadColdStartSeed(userId: string, startDate: string): Promise<FitnessAnchor | null> {
  const db = useDb()
  const W = schema.intervalsIcuWorkouts
  const dayBefore = isoDate(addDays(parseISO(startDate), -1))
  const from = isoDate(addDays(parseISO(startDate), -COLD_START_LOOKBACK_DAYS))
  const rows = await db
    .select({ date: W.workoutDate, load: sql<string | null>`${W.payload}->>'trainingLoad'` })
    .from(W)
    .where(and(userLiveWorkouts(userId), gte(W.workoutDate, from), lte(W.workoutDate, dayBefore)))
  const dailyLoad = new Map<string, number>()
  for (const r of rows) {
    const load = num(r.load)
    if (r.date && load) dailyLoad.set(String(r.date), (dailyLoad.get(String(r.date)) ?? 0) + load)
  }
  if (!dailyLoad.size) return null
  const series = buildFitnessSeries({
    startDate: from,
    endDate: dayBefore,
    inputs: { dailyLoad, wellnessAnchors: new Map(), activityAnchors: new Map() },
  })
  const last = series[series.length - 1]
  return last ? { ctl: last.ctl, atl: last.atl } : null
}
