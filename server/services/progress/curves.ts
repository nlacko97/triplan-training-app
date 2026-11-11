import { sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { loadAthleteToday } from '../../utils/athlete-tz'
import { getPaceCurves, getPowerCurves, type CurveResponse, type PaceCurve, type PowerCurve } from '../records/intervalsCurves'
import { paceCurvesFromBests, powerCurvesFromBests } from '../records/streamCurves'
import { loadCreds, loadStreamBests } from '../records/build'
import { plausiblePower, plausibleRun, type WorkoutLite } from '../records/compute'
import { POWER_BEST_SECS, RUN_BEST_M } from '../garmin/bests'
import type { CurveHeatRow, CurveLine, CurveSet, CurvesResponse } from '~~/shared/progress'

/**
 * Power and pace curves through time (Progress page, Part C of the Nov 2026
 * review): mean-max curve for this season / last season / all time on a log
 * duration axis, and a months × durations heatmap coloured by % of the
 * all-time best.
 *
 * Source: intervals.icu's best-effort curves with one range per month (one
 * request per sport, ~150 ms), or, for Garmin-only athletes, the per-activity
 * `computed.bests` (records/streamCurves.ts). intervals power curves truncate
 * to whole watts; that is fine at this zoom (the PR wall re-derives exact
 * bests from streams). Efforts from tombstoned activities are dropped.
 */

export const CURVE_SECS = [5, 15, 30, 60, 120, 300, 600, 1200, 1800, 3600, 5400, 7200]
export const CURVE_RUN_M = [400, 800, 1000, 1609.34, 3000, 5000, 10000, 21097.5]

type Raw = { id: string; xs: number[]; values: number[]; activityIds: Array<string | undefined> }

const monthRange = (ym: string) => {
  const y = Number(ym.slice(0, 4))
  const m = Number(ym.slice(5, 7))
  return { from: `${ym}-01`, to: new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10) }
}

export function monthsBetween(from: string, to: string): string[] {
  const out: string[] = []
  let y = Number(from.slice(0, 4))
  let m = Number(from.slice(5, 7))
  for (let i = 0; i < 120; i++) {
    const k = `${y}-${String(m).padStart(2, '0')}`
    if (k > to.slice(0, 7)) break
    out.push(k)
    m++
    if (m > 12) {
      m = 1
      y++
    }
  }
  return out
}

/** Value at the curve x closest to `target` (within 3 %), else null. */
function at(raw: Raw | undefined, target: number): { v: number; id: string | null } | null {
  if (!raw) return null
  let best = -1
  let bestErr = Infinity
  for (let i = 0; i < raw.xs.length; i++) {
    const err = Math.abs(raw.xs[i]! - target) / target
    if (err < bestErr) {
      bestErr = err
      best = i
    }
  }
  if (best < 0 || bestErr > 0.03) return null
  return { v: raw.values[best]!, id: raw.activityIds[best] ?? null }
}

/**
 * Pure: curve lines + heatmap from raw curves keyed by id ('all', season ids,
 * one `r.<from>.<to>` per month). `better`: bike = higher watts, run = lower time.
 */
export function buildCurveSet(args: {
  sport: 'bike' | 'run'
  raws: Raw[]
  xs: number[]
  ids: { allTime: string; season: string; lastSeason: string; months: Array<{ month: string; id: string }> }
  labels: { season: string; lastSeason: string }
  live: (activityId: string | null) => boolean
  plausible: (x: number, v: number) => boolean
  source: string
}): CurveSet | null {
  const byId = new Map(args.raws.map((r) => [r.id, r]))
  const read = (id: string) =>
    args.xs.map((x) => {
      const p = at(byId.get(id), x)
      return p && args.live(p.id) && args.plausible(x, p.v) ? p : null
    })
  const line = (key: CurveLine['id'], id: string, label: string): CurveLine => {
    const ps = read(id)
    return { id: key, label, values: ps.map((p) => (p ? Math.round(p.v * 10) / 10 : null)), activityIds: ps.map((p) => p?.id ?? null) }
  }
  const months = args.ids.months.map((m) => ({ month: m.month, ps: read(m.id) }))
  const allTime = line('allTime', args.ids.allTime, 'All time')
  // The all-time line is at least as good as every month (tombstone filtering can leave it worse).
  const better = (a: number, b: number) => (args.sport === 'bike' ? a > b : a < b)
  allTime.values = allTime.values.map((v, i) => {
    let best = v
    for (const m of months) {
      const mv = m.ps[i]?.v ?? null
      if (mv !== null && (best === null || better(mv, best))) {
        best = mv
        allTime.activityIds[i] = m.ps[i]!.id
      }
    }
    return best
  })
  if (allTime.values.every((v) => v === null)) return null
  const heat: CurveHeatRow[] = months.map((m) => ({
    month: m.month,
    values: m.ps.map((p) => (p ? Math.round(p.v * 10) / 10 : null)),
    pct: m.ps.map((p, i) => {
      const best = allTime.values[i]
      if (!p || !best) return null
      return Math.round((args.sport === 'bike' ? p.v / best : best / p.v) * 1000) / 10
    }),
  }))
  return {
    sport: args.sport,
    xs: args.xs,
    lines: [line('season', args.ids.season, args.labels.season), line('lastSeason', args.ids.lastSeason, args.labels.lastSeason), allTime],
    heat: heat.filter((h) => h.values.some((v) => v !== null)),
    source: args.source,
  }
}

const fromPower = (r: CurveResponse<PowerCurve>): Raw[] => r.list.map((c) => ({ id: c.id, xs: c.secs, values: c.values, activityIds: c.activity_id ?? [] }))
const fromPace = (r: CurveResponse<PaceCurve>): Raw[] => r.list.map((c) => ({ id: c.id, xs: c.distance, values: c.values, activityIds: c.activity_id ?? [] }))

const cache = new Map<string, { at: number; value: CurvesResponse }>()
const TTL_MS = 10 * 60_000

export async function loadCurves(userId: string): Promise<CurvesResponse> {
  const hit = cache.get(userId)
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value
  const db = useDb()
  const W = schema.intervalsIcuWorkouts
  const [today, creds, rows] = await Promise.all([
    loadAthleteToday(userId, db),
    loadCreds(userId),
    db
      .select({
        id: W.id,
        externalId: W.externalId,
        date: W.workoutDate,
        sport: W.sportType,
        title: sql<string | null>`${W.payload}->>'title'`,
      })
      .from(W)
      .where(userLiveWorkouts(userId)),
  ])
  const live = new Set(rows.map((r) => r.externalId))
  const first = rows.reduce<string | null>((m, r) => (r.date && (!m || r.date < m) ? r.date : m), null) ?? today
  const year = Number(today.slice(0, 4))
  const ids = {
    allTime: 'all',
    season: `r.${year}-01-01.${today}`,
    lastSeason: `r.${year - 1}-01-01.${year - 1}-12-31`,
    months: monthsBetween(first, today).map((month) => {
      const r = monthRange(month)
      return { month, id: `r.${r.from}.${r.to < today ? r.to : today}` }
    }),
  }
  const allIds = [ids.allTime, ids.season, ids.lastSeason, ...ids.months.map((m) => m.id)]
  const labels = { season: String(year), lastSeason: String(year - 1) }

  let bikeRaw: Raw[] = []
  let runRaw: Raw[] = []
  let bikeXs = CURVE_SECS
  let runXs = CURVE_RUN_M
  let source: string
  if (creds) {
    const [p, r] = await Promise.all([
      getPowerCurves(creds, allIds, 'Ride').catch(() => null),
      getPaceCurves(creds, allIds, 'Run').catch(() => null),
    ])
    bikeRaw = p ? fromPower(p) : []
    runRaw = r ? fromPace(r) : []
    source = 'intervals.icu best-effort curves (power truncated to whole watts)'
  } else {
    const byExternal = new Map<string, WorkoutLite>(
      rows
        .filter((r) => r.date)
        .map((r) => [r.externalId, { id: r.id, externalId: r.externalId, date: r.date!, sport: r.sport as WorkoutLite['sport'], title: r.title, distanceM: null, movingTimeSec: null, durationSec: null, trainingLoad: null, weightedAvgPower: null, estimatedFtp: null }]),
    )
    const bests = await loadStreamBests(userId, byExternal, null)
    bikeXs = POWER_BEST_SECS
    runXs = RUN_BEST_M.filter((m) => m >= 400)
    bikeRaw = fromPower(powerCurvesFromBests(bests.power, allIds, bikeXs))
    runRaw = fromPace(paceCurvesFromBests(bests.run, allIds, runXs))
    source = 'Best efforts from your Garmin files'
  }
  const isLive = (id: string | null) => id === null || live.has(id)
  const value: CurvesResponse = {
    bike: buildCurveSet({ sport: 'bike', raws: bikeRaw, xs: bikeXs, ids, labels, live: isLive, plausible: (_, v) => plausiblePower(v) && v > 0, source }),
    run: buildCurveSet({ sport: 'run', raws: runRaw, xs: runXs, ids, labels, live: isLive, plausible: (m, v) => plausibleRun(m)(v), source }),
  }
  cache.set(userId, { at: Date.now(), value })
  return value
}
