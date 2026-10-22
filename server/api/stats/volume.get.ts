import { z } from 'zod'
import { and, gte, lte, asc } from 'drizzle-orm'
import { requireAuth } from '../../utils/require-auth'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import type { Activity, SportType } from '../../services/sync/normalize'

/**
 * Strava-style training-volume chart. Buckets distance or time by sport over a
 * selectable range, with an optional comparison period overlaid (aligned bucket
 * for bucket) so the athlete can hold this training block against a previous
 * one — last quarter, a year ago, two years ago.
 *
 * Granularity is daily for the short ranges (week / month) and weekly for the
 * longer ones, matching how Strava presents the same views.
 */

const RANGES = ['week', 'month', '3m', '6m', 'ytd', 'year'] as const
const SPORTS = ['all', 'swim', 'bike', 'run'] as const
const COMPARES = ['none', 'prev', 'year1', 'year2'] as const

const querySchema = z.object({
  metric: z.enum(['distance', 'time']).default('distance'),
  sport: z.enum(SPORTS).default('all'),
  range: z.enum(RANGES).default('3m'),
  compare: z.enum(COMPARES).default('none'),
})

const DAY = 86_400_000

function isoOf(d: Date): string {
  return d.toISOString().slice(0, 10)
}
function parse(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`)
}
function addDays(iso: string, n: number): string {
  return isoOf(new Date(parse(iso).getTime() + n * DAY))
}
function mondayOf(iso: string): string {
  const d = parse(iso)
  const day = d.getUTCDay() || 7 // Sun → 7
  return addDays(iso, -(day - 1))
}
function daysBetween(a: string, b: string): number {
  return Math.round((parse(b).getTime() - parse(a).getTime()) / DAY)
}

type Period = {
  start: string // first bucket's start date (a Monday when weekly)
  bucketCount: number
  granularity: 'daily' | 'weekly'
}

/** Build the current period for a range, ending today. */
function currentPeriod(range: (typeof RANGES)[number], todayIso: string): Period {
  switch (range) {
    case 'week':
      return { start: addDays(todayIso, -6), bucketCount: 7, granularity: 'daily' }
    case 'month':
      return { start: addDays(todayIso, -29), bucketCount: 30, granularity: 'daily' }
    case '3m': {
      const start = addDays(mondayOf(todayIso), -12 * 7)
      return { start, bucketCount: 13, granularity: 'weekly' }
    }
    case '6m': {
      const start = addDays(mondayOf(todayIso), -25 * 7)
      return { start, bucketCount: 26, granularity: 'weekly' }
    }
    case 'ytd': {
      const jan1 = `${todayIso.slice(0, 4)}-01-01`
      const start = mondayOf(jan1)
      const count = Math.floor(daysBetween(start, mondayOf(todayIso)) / 7) + 1
      return { start, bucketCount: count, granularity: 'weekly' }
    }
    case 'year': {
      const start = addDays(mondayOf(todayIso), -51 * 7)
      return { start, bucketCount: 52, granularity: 'weekly' }
    }
  }
}

/** How far back the comparison period is shifted, in days. */
function compareShiftDays(compare: (typeof COMPARES)[number], period: Period): number | null {
  if (compare === 'none') return null
  const periodDays = period.granularity === 'daily' ? period.bucketCount : period.bucketCount * 7
  if (compare === 'prev') return periodDays
  if (compare === 'year1') return 364 // 52 weeks — preserves weekday/Monday alignment
  return 728 // year2
}

function bucketIndex(period: Period, date: string): number {
  const delta = daysBetween(period.start, date)
  if (delta < 0) return -1
  const idx = period.granularity === 'daily' ? delta : Math.floor(delta / 7)
  return idx < period.bucketCount ? idx : -1
}

function bucketStart(period: Period, idx: number): string {
  return addDays(period.start, period.granularity === 'daily' ? idx : idx * 7)
}

export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const parsed = querySchema.safeParse(getQuery(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid query' })
  }
  const { metric, sport, range, compare } = parsed.data

  const db = useDb()
  const todayIso = isoOf(new Date())
  const period = currentPeriod(range, todayIso)
  const shift = compareShiftDays(compare, period)
  const comparePeriod: Period | null =
    shift === null ? null : { ...period, start: addDays(period.start, -shift) }

  // Fetch every activity from the earliest start we need through today.
  const earliest = comparePeriod ? comparePeriod.start : period.start
  const rows = await db.query.intervalsIcuWorkouts.findMany({
    where: and(
      userLiveWorkouts(user.id),
      gte(schema.intervalsIcuWorkouts.workoutDate, earliest),
      lte(schema.intervalsIcuWorkouts.workoutDate, todayIso),
    ),
    orderBy: [asc(schema.intervalsIcuWorkouts.workoutDate)],
  })
  const activities: Activity[] = rows.map((r) => r.payload as unknown as Activity)

  const want = (s: SportType) => sport === 'all' || s === sport
  const valueOf = (a: Activity) =>
    metric === 'distance' ? (a.distanceM ?? 0) / 1000 : (a.durationSec ?? 0) / 3600

  const current = new Array<number>(period.bucketCount).fill(0)
  const previous = comparePeriod ? new Array<number>(comparePeriod.bucketCount).fill(0) : null

  for (const a of activities) {
    if (!a.date || !want(a.sport)) continue
    const v = valueOf(a)
    if (v <= 0) continue
    const ci = bucketIndex(period, a.date)
    if (ci >= 0) current[ci]! += v
    if (comparePeriod && previous) {
      const pi = bucketIndex(comparePeriod, a.date)
      if (pi >= 0) previous[pi]! += v
    }
  }

  const round = (n: number) => Math.round(n * 100) / 100
  const buckets = current.map((cur, i) => ({
    start: bucketStart(period, i),
    current: round(cur),
    compare: previous ? round(previous[i] ?? 0) : null,
  }))

  const sum = (arr: number[]) => arr.reduce((s, n) => s + n, 0)
  const currentTotal = round(sum(current))
  const compareTotal = previous ? round(sum(previous)) : null
  const deltaPct =
    compareTotal && compareTotal > 0 ? Math.round(((currentTotal - compareTotal) / compareTotal) * 100) : null

  const compareLabel =
    compare === 'none'
      ? null
      : compare === 'prev'
        ? 'Previous period'
        : compare === 'year1'
          ? '1 year ago'
          : '2 years ago'

  return {
    metric,
    sport,
    range,
    compare,
    granularity: period.granularity,
    unit: metric === 'distance' ? 'km' : 'h',
    from: period.start,
    to: todayIso,
    compareFrom: comparePeriod ? comparePeriod.start : null,
    compareTo: shift !== null ? addDays(todayIso, -shift) : null,
    buckets,
    totals: { current: currentTotal, compare: compareTotal, deltaPct },
    compareLabel,
  }
})
