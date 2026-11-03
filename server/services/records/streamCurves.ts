import type { CurveResponse, PaceCurve, PowerCurve } from './intervalsCurves'

/**
 * Best-effort curves in intervals.icu's response shape, built from our own
 * per-activity bests (Garmin FIT streams, garmin/bests.ts), so the PR wall
 * works the same for athletes without intervals.icu. Curve ids are the ones
 * the PR wall asks for: 'all' or `r.<from>.<to>` (inclusive dates).
 */

export type ActivityBests = {
  externalId: string
  date: string
  name: string | null
  /** Window seconds or metres → value (watts, or elapsed seconds). */
  values: Record<string, number>
}

function inCurve(id: string, date: string): boolean {
  if (id === 'all') return true
  const m = /^r\.(\d{4}-\d{2}-\d{2})\.(\d{4}-\d{2}-\d{2})$/.exec(id)
  return !!m && date >= m[1]! && date <= m[2]!
}

function build(acts: ActivityBests[], ids: string[], xs: number[], better: 'higher' | 'lower') {
  const activities: CurveResponse<PowerCurve>['activities'] = {}
  const list = []
  for (const id of ids) {
    const pts: { x: number; value: number; activityId: string }[] = []
    for (const x of xs) {
      let best: { value: number; activityId: string } | null = null
      for (const a of acts) {
        const v = a.values[String(x)]
        if (v === undefined || !inCurve(id, a.date)) continue
        if (!best || (better === 'higher' ? v > best.value : v < best.value)) best = { value: v, activityId: a.externalId }
      }
      if (best) pts.push({ x, ...best })
    }
    if (!pts.length) continue
    for (const p of pts) {
      const a = acts.find((x) => x.externalId === p.activityId)!
      activities[a.externalId] ??= { id: a.externalId, name: a.name, start_date_local: a.date }
    }
    list.push({ id, xs: pts.map((p) => p.x), values: pts.map((p) => p.value), activity_id: pts.map((p) => p.activityId) })
  }
  return { list, activities }
}

export function powerCurvesFromBests(acts: ActivityBests[], ids: string[], secs: number[]): CurveResponse<PowerCurve> {
  const { list, activities } = build(acts, ids, secs, 'higher')
  return { list: list.map(({ xs, ...c }) => ({ ...c, secs: xs })), activities }
}

export function paceCurvesFromBests(acts: ActivityBests[], ids: string[], distances: number[]): CurveResponse<PaceCurve> {
  const { list, activities } = build(acts, ids, distances, 'lower')
  return { list: list.map(({ xs, ...c }) => ({ ...c, distance: xs })), activities }
}
