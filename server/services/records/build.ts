/**
 * Assembles the PR wall for one user: DB activities + intervals.icu best-effort
 * curves + the fitness series → RecordsResponse. Cached 10 min per user.
 *
 * Athletes without intervals.icu (Garmin-only) get the same curves built from
 * the per-activity bests the Garmin load pass stores (garmin/bests.ts).
 *
 * Curve fetches are best-effort: if intervals.icu is unreachable (or there
 * are no bests) the bike/run/swim cards fall back to activity-level estimates
 * (eFTP / weighted power, whole-activity times) and `curves.*` reports
 * 'unavailable'.
 */
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { decryptSecret } from '../../utils/crypto'
import { userLiveWorkouts } from '../../utils/workouts'
import { addDaysIso } from '../../utils/date-tz'
import { loadAthleteToday } from '../../utils/athlete-tz'
import type { Activity } from '../sync/normalize'
import { loadFitnessSeries } from '../insights/fitness'
import type { IntervalsIcuCredentials } from '../sync/intervalsIcu'
import {
  getActivityPowerStream,
  getPaceCurves,
  getPowerCurves,
  type CurveResponse,
  type PaceCurve,
  type PowerCurve,
} from './intervalsCurves'
import {
  bestRollingPower,
  curveWinners,
  refineWithExact,
  type ExactEffort,
  activityRecord,
  buildContext,
  ctlRecord,
  curveIdsFor,
  curveRecord,
  finalizeCard,
  longestStreakIn,
  plausiblePower,
  plausibleRun,
  plausibleSwim,
  streaks,
  weeklyRecord,
  weeklyTotals,
  wholeActivityTime,
  type CurveLookup,
  type RecordsContext,
  type WorkoutLite,
} from './compute'
import { paceCurvesFromBests, powerCurvesFromBests, type ActivityBests } from './streamCurves'
import { garminExternalId } from '../garmin/normalize'
import type { GarminBests } from '../garmin/bests'
import type { RecordCard, RecordsResponse } from './types'

const CACHE_TTL_MS = 10 * 60_000
/** Past this age a cached wall is not served any more; before it, a stale one is served while a rebuild runs. */
const STALE_MAX_MS = 24 * 60 * 60_000
const cache = new Map<string, { at: number; value: RecordsResponse }>()
const inFlight = new Map<string, Promise<RecordsResponse>>()

export function clearRecordsCache(userId?: string) {
  if (userId) cache.delete(userId)
  else cache.clear()
}

const POWER_DURATIONS: Array<[number, string]> = [
  [5, '5 s'],
  [60, '1 min'],
  [300, '5 min'],
  [1200, '20 min'],
  [3600, '60 min'],
]
const RUN_DISTANCES: Array<[number, string]> = [
  [1000, '1 km'],
  [5000, '5 km'],
  [10000, '10 km'],
  [21097.5, 'Half marathon'],
]
const SWIM_DISTANCES: Array<[number, string]> = [
  [100, '100 m'],
  [400, '400 m'],
  [1500, '1500 m'],
]

/**
 * Exact per-activity bests for every POWER_DURATIONS window, keyed by intervals
 * external id. Streams of a finished ride never change, so this lives for the
 * process lifetime.
 */
const exactPowerCache = new Map<string, Map<number, number | null>>()
const MAX_STREAM_FETCHES = 15
const STREAM_CONCURRENCY = 5
const RECENT_RIDE_DAYS = 14

async function exactPowerFor(creds: IntervalsIcuCredentials, ids: string[]): Promise<void> {
  const todo = ids.filter((id) => !exactPowerCache.has(id)).slice(0, MAX_STREAM_FETCHES)
  // A few streams at a time: fifteen sequential round trips were most of a cold load.
  for (let i = 0; i < todo.length; i += STREAM_CONCURRENCY) {
    await Promise.all(
      todo.slice(i, i + STREAM_CONCURRENCY).map(async (id) => {
        const stream = await settle(getActivityPowerStream(creds, id))
        const bests = new Map<number, number | null>()
        for (const [secs] of POWER_DURATIONS) {
          bests.set(secs, stream ? bestRollingPower(stream.watts, stream.time, secs) : null)
        }
        exactPowerCache.set(id, bests)
      }),
    )
  }
}

export async function loadCreds(userId: string): Promise<IntervalsIcuCredentials | null> {
  const cfg = await useDb().query.intervalsIcuConfig.findFirst({
    where: eq(schema.intervalsIcuConfig.userId, userId),
  })
  if (!cfg?.athleteId || !cfg.apiKeyEncrypted) return null
  try {
    return { athleteId: cfg.athleteId, apiKey: decryptSecret(cfg.apiKeyEncrypted) }
  } catch {
    return null
  }
}

async function settle<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p
  } catch {
    return null
  }
}

/**
 * Per-activity bests of the athlete's live Garmin rows (device duplicates
 * skipped), implausible values dropped up front so the next-best effort wins.
 */
export async function loadStreamBests(userId: string, byExternal: Map<string, WorkoutLite>, cssSecPer100: number | null) {
  const A = schema.garminActivities
  const rows = await useDb()
    .select({ gid: A.garminActivityId, bests: sql<GarminBests | null>`${A.computed}->'bests'`, dup: sql<string | null>`${A.computed}->>'duplicateOf'` })
    .from(A)
    .where(and(eq(A.userId, userId), isNull(A.deletedAt)))
  const out = { power: [] as ActivityBests[], run: [] as ActivityBests[], swim: [] as ActivityBests[] }
  const keep = (values: Record<string, number> | undefined, ok: (x: number, v: number) => boolean) =>
    Object.fromEntries(Object.entries(values ?? {}).filter(([x, v]) => ok(Number(x), v)))
  for (const r of rows) {
    const w = byExternal.get(garminExternalId(r.gid))
    if (!w || r.dup || !r.bests) continue
    const base = { externalId: w.externalId, date: w.date, name: w.title }
    if (w.sport === 'bike' && r.bests.power) out.power.push({ ...base, values: keep(r.bests.power, (_, v) => plausiblePower(v)) })
    if (w.sport === 'run' && r.bests.pace) out.run.push({ ...base, values: keep(r.bests.pace, (m, v) => plausibleRun(m)(v)) })
    if (w.sport === 'swim' && r.bests.pace) out.swim.push({ ...base, values: keep(r.bests.pace, (m, v) => plausibleSwim(m, cssSecPer100)(v)) })
  }
  return out
}

/** loadFitnessSeries caps its window, so fetch ~3 years in ≤300-day chunks. */
async function loadFitnessHistory(userId: string, today: string) {
  const chunks: Array<[string, string]> = []
  let to = today
  for (let i = 0; i < 4; i++) {
    const from = addDaysIso(to, -299)
    chunks.unshift([from, to])
    to = addDaysIso(from, -1)
  }
  const parts = await Promise.all(chunks.map(([f, t]) => settle(loadFitnessSeries(userId, f, t))))
  const all = parts.flatMap((p) => p ?? [])
  return all.length ? all : null
}

const P = schema.intervalsIcuWorkouts.payload
const leanPayload = sql`jsonb_build_object(
  'date', ${P}->'date', 'sport', ${P}->'sport', 'title', ${P}->'title',
  'distanceM', ${P}->'distanceM', 'movingTimeSec', ${P}->'movingTimeSec',
  'durationSec', ${P}->'durationSec', 'trainingLoad', ${P}->'trainingLoad',
  'weightedAvgPower', ${P}->'weightedAvgPower', 'estimatedFtp', ${P}->'estimatedFtp')`

function rebuild(userId: string): Promise<RecordsResponse> {
  let p = inFlight.get(userId)
  if (!p) {
    p = computeRecords(userId).finally(() => inFlight.delete(userId))
    inFlight.set(userId, p)
  }
  return p
}

/**
 * Fresh wall (< 10 min) from memory; an older one (< 24 h) is served at once
 * while a rebuild runs in the background, so the page never waits on
 * intervals.icu after the first visit. `fresh` always rebuilds.
 */
export async function buildRecords(userId: string, opts: { fresh?: boolean } = {}): Promise<RecordsResponse> {
  const hit = cache.get(userId)
  if (!opts.fresh && hit) {
    const age = Date.now() - hit.at
    if (age < CACHE_TTL_MS) return hit.value
    if (age < STALE_MAX_MS) {
      void rebuild(userId).catch(() => {})
      return hit.value
    }
  }
  return rebuild(userId)
}

async function computeRecords(userId: string): Promise<RecordsResponse> {
  const db = useDb()
  const ctx: RecordsContext = buildContext(await loadAthleteToday(userId, db))

  const [rows, tombRows, creds, metricsRow] = await Promise.all([
    // Only the handful of fields the wall reads, not each activity's full payload and raw JSON.
    db
      .select({
        id: schema.intervalsIcuWorkouts.id,
        externalId: schema.intervalsIcuWorkouts.externalId,
        workoutDate: schema.intervalsIcuWorkouts.workoutDate,
        payload: sql<Partial<Activity>>`${leanPayload}`,
      })
      .from(schema.intervalsIcuWorkouts)
      .where(userLiveWorkouts(userId)),
    db.query.intervalsIcuWorkouts.findMany({
      where: and(eq(schema.intervalsIcuWorkouts.userId, userId), isNotNull(schema.intervalsIcuWorkouts.deletedAt)),
      columns: { externalId: true },
    }),
    loadCreds(userId),
    db.query.athleteMetrics.findFirst({ where: eq(schema.athleteMetrics.userId, userId) }),
  ])
  const cssRaw = (metricsRow?.payload as Record<string, unknown> | undefined)?.cssSecondsPer100m
  const cssSecPer100 = typeof cssRaw === 'number' ? cssRaw : null

  const workouts: WorkoutLite[] = []
  const liveIdByExternal = new Map<string, number>()
  for (const r of rows) {
    const a = r.payload as Partial<Activity>
    const date = a.date ?? r.workoutDate
    if (!date) continue
    liveIdByExternal.set(r.externalId, r.id)
    workouts.push({
      id: r.id,
      externalId: r.externalId,
      date,
      sport: a.sport as WorkoutLite['sport'],
      title: a.title ?? null,
      distanceM: a.distanceM ?? null,
      movingTimeSec: a.movingTimeSec ?? null,
      durationSec: a.durationSec ?? null,
      trainingLoad: a.trainingLoad ?? null,
      weightedAvgPower: a.weightedAvgPower ?? null,
      estimatedFtp: a.estimatedFtp ?? null,
    })
  }
  const lookup: CurveLookup = {
    liveIdByExternal,
    tombstoned: new Set(tombRows.map((t) => t.externalId)),
  }

  const ids = curveIdsFor(ctx)
  const workoutByExternal = new Map(workouts.map((w) => [w.externalId, w]))
  const streamBests = creds ? null : await loadStreamBests(userId, workoutByExternal, cssSecPer100)
  const [power, run, swim, fitness] = await Promise.all([
    creds
      ? settle(getPowerCurves(creds, ids, 'Ride'))
      : powerCurvesFromBests(streamBests!.power, ids, POWER_DURATIONS.map(([s]) => s)),
    creds
      ? settle(getPaceCurves(creds, ids, 'Run'))
      : paceCurvesFromBests(streamBests!.run, ids, RUN_DISTANCES.map(([m]) => m)),
    creds
      ? settle(getPaceCurves(creds, ids, 'Swim'))
      : paceCurvesFromBests(streamBests!.swim, ids, SWIM_DISTANCES.map(([m]) => m)),
    loadFitnessHistory(userId, ctx.today),
  ])
  const curveSource = creds ? ('intervals-curve' as const) : ('stream-curve' as const)

  const cards: RecordCard[] = []
  const bike = workouts.filter((w) => w.sport === 'bike')

  // ── Bike power ──
  // Candidates for exact refinement: every curve window's winner plus recent
  // rides (a brand-new effort that ties a rounded record must still win).
  let exactIds: string[] = []
  if (creds && power && power.list.length) {
    const recentFrom = addDaysIso(ctx.today, -RECENT_RIDE_DAYS)
    const candidates = new Set<string>()
    for (const [secs] of POWER_DURATIONS) {
      for (const id of curveWinners(power as CurveResponse<PowerCurve>, secs)) candidates.add(id)
    }
    for (const w of bike) if (w.date >= recentFrom && w.weightedAvgPower) candidates.add(w.externalId)
    const live = [...candidates].filter((id) => liveIdByExternal.has(id) && !lookup.tombstoned.has(id))
    await exactPowerFor(creds, live)
    exactIds = live
  }
  for (const [secs, label] of POWER_DURATIONS) {
    const base = { id: `bike-power-${secs}`, category: 'bike' as const, label: `${label} power`, unit: 'watts' as const, better: 'higher' as const }
    if (power && power.list.length) {
      const curve = curveRecord(power as CurveResponse<PowerCurve>, secs, 'higher', ctx, lookup, plausiblePower)
      const efforts: ExactEffort[] = []
      for (const id of exactIds) {
        const w = workoutByExternal.get(id)
        const watts = exactPowerCache.get(id)?.get(secs)
        if (w && watts && plausiblePower(watts)) efforts.push({ externalId: id, date: w.date, name: w.title, watts })
      }
      cards.push(
        finalizeCard(
          creds
            ? { ...base, source: curveSource, note: 'Best effort from the intervals.icu power curve, refined from the power stream' }
            : { ...base, source: curveSource, note: 'Best effort from your power streams' },
          refineWithExact(curve, efforts, ctx),
          ctx,
        ),
      )
    }
  }
  if (!power || !power.list.length) {
    cards.push(
      finalizeCard(
        { id: 'bike-eftp', category: 'bike', label: 'Estimated FTP', unit: 'watts', better: 'higher', source: 'activity', note: 'Highest per-ride eFTP (curves unavailable)' },
        activityRecord(bike, (w) => (w.estimatedFtp && w.estimatedFtp < 600 ? w.estimatedFtp : null), 'higher', ctx),
        ctx,
      ),
      finalizeCard(
        { id: 'bike-np', category: 'bike', label: 'Best weighted power', unit: 'watts', better: 'higher', source: 'activity', note: 'Highest per-ride weighted average power (curves unavailable)' },
        activityRecord(bike, (w) => (w.weightedAvgPower && w.weightedAvgPower < 600 ? w.weightedAvgPower : null), 'higher', ctx),
        ctx,
      ),
    )
  }

  // ── Run ──
  for (const [m, label] of RUN_DISTANCES) {
    const base = { id: `run-${Math.round(m)}`, category: 'run' as const, label, unit: 'duration' as const, better: 'lower' as const, distanceM: m }
    if (run && run.list.length) {
      cards.push(
        finalizeCard(
          { ...base, source: curveSource, note: creds ? 'Fastest segment of any run (intervals.icu pace curve)' : 'Fastest segment of any run (from your watch files)' },
          curveRecord(run as CurveResponse<PaceCurve>, m, 'lower', ctx, lookup, plausibleRun(m)),
          ctx,
        ),
      )
    } else {
      cards.push(
        finalizeCard(
          { ...base, source: 'activity', note: 'Whole-activity time, runs of exactly this distance only' },
          activityRecord(workouts, wholeActivityTime('run', m), 'lower', ctx),
          ctx,
        ),
      )
    }
  }

  // ── Swim ──
  for (const [m, label] of SWIM_DISTANCES) {
    const base = { id: `swim-${m}`, category: 'swim' as const, label, unit: 'duration' as const, better: 'lower' as const, distanceM: m }
    if (swim && swim.list.length) {
      cards.push(
        finalizeCard(
          { ...base, source: curveSource, note: creds ? 'Fastest segment of any swim (intervals.icu pace curve)' : 'Fastest segment of any swim (from your watch files)' },
          curveRecord(swim as CurveResponse<PaceCurve>, m, 'lower', ctx, lookup, plausibleSwim(m, cssSecPer100)),
          ctx,
        ),
      )
    } else {
      cards.push(
        finalizeCard(
          { ...base, source: 'activity', note: 'Whole-activity time, swims of exactly this distance only' },
          activityRecord(workouts, wholeActivityTime('swim', m), 'lower', ctx),
          ctx,
        ),
      )
    }
  }

  // ── Longest ──
  for (const [sport, label] of [['bike', 'Longest ride'], ['run', 'Longest run'], ['swim', 'Longest swim']] as const) {
    cards.push(
      finalizeCard(
        { id: `longest-${sport}`, category: sport, label, unit: 'distance', better: 'higher', source: 'activity' },
        activityRecord(workouts, (w) => (w.sport === sport ? w.distanceM : null), 'higher', ctx),
        ctx,
      ),
    )
  }

  // ── Volume ──
  const weeks = weeklyTotals(workouts)
  cards.push(
    finalizeCard(
      { id: 'week-hours', category: 'volume', label: 'Biggest week · hours', unit: 'hours', better: 'higher', source: 'activity', note: 'Swim + bike + run, week starting on the date shown' },
      weeklyRecord(weeks, (w) => w.seconds, ctx),
      ctx,
    ),
    finalizeCard(
      { id: 'week-load', category: 'volume', label: 'Biggest week · load', unit: 'load', better: 'higher', source: 'activity', note: 'Swim + bike + run, week starting on the date shown' },
      weeklyRecord(weeks, (w) => Math.round(w.load), ctx),
      ctx,
    ),
  )
  const runs = streaks(workouts.map((w) => w.date))
  cards.push(
    finalizeCard(
      { id: 'streak', category: 'volume', label: 'Longest streak', unit: 'days', better: 'higher', source: 'activity', note: 'Consecutive days with an activity; date is the last day' },
      {
        allTime: longestStreakIn(runs),
        season: longestStreakIn(runs, ctx.season),
        progression: ctx.quarters.map((q) => ({ label: q.label, from: q.from, value: longestStreakIn(runs, q)?.value ?? null })),
      },
      ctx,
    ),
  )

  // ── Fitness ──
  if (fitness) {
    cards.push(
      finalizeCard(
        { id: 'ctl', category: 'fitness', label: 'Highest CTL', unit: 'ctl', better: 'higher', source: 'fitness', note: 'One-day sync spikes are ignored' },
        ctlRecord(
          fitness.filter((p) => !p.isProjection).map((p) => ({ date: p.date, ctl: p.ctl })),
          ctx,
        ),
        ctx,
      ),
    )
  }

  const value: RecordsResponse = {
    generatedAt: new Date().toISOString(),
    season: ctx.season,
    week: ctx.week,
    curves: {
      power: power?.list.length ? 'ok' : 'unavailable',
      run: run?.list.length ? 'ok' : 'unavailable',
      swim: swim?.list.length ? 'ok' : 'unavailable',
    },
    records: cards,
  }
  cache.set(userId, { at: Date.now(), value })
  return value
}
