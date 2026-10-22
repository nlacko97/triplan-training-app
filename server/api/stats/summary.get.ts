import { z } from 'zod'
import { and, eq, gte, lte, asc } from 'drizzle-orm'
import { requireAuth } from '../../utils/require-auth'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { addDaysIso, localTodayIso } from '../../utils/date-tz'
import type { Activity, SportType } from '../../services/sync/normalize'
import { loadFitnessSeries } from '../../services/insights/fitness'

/**
 * Aggregated training-load summary powering the stats page. Pulls activities
 * inside the window, then builds:
 *   - weekly stacked load (by sport, last N weeks)
 *   - daily form curve (ATL/CTL/TSB) via the shared fitness series
 *   - sport totals (hours, distance, sessions, avg pace/power)
 *   - 12-week activity heatmap
 *
 * All math runs in-process — at this scale it's <1ms over <500 rows.
 */

const querySchema = z.object({
  days: z.coerce.number().int().min(7).max(365).optional(),
})

type SportTotals = {
  sport: SportType
  sessions: number
  hours: number
  distanceKm: number
  avgHr: number | null
  trainingLoad: number
}

type WeekRow = {
  weekStart: string // YYYY-MM-DD (Monday)
  swim: number
  bike: number
  run: number
  strength: number
  other: number
  total: number
}

type FormPoint = {
  date: string
  atl: number | null
  ctl: number | null
  tsb: number | null
  load: number
  /** True for days after the last real data point (decay only). */
  projected: boolean
}

function isoMonday(d: Date): string {
  const day = d.getUTCDay() || 7
  const monday = new Date(d)
  monday.setUTCDate(d.getUTCDate() - (day - 1))
  return monday.toISOString().slice(0, 10)
}

export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const q = getQuery(event)
  const parsed = querySchema.safeParse(q)
  const days = parsed.success ? (parsed.data.days ?? 84) : 84 // 12 weeks default

  const db = useDb()
  // Window in the athlete's timezone so "today" matches the insights builder.
  const cfg = await db.query.intervalsIcuConfig.findFirst({
    where: eq(schema.intervalsIcuConfig.userId, user.id),
    columns: { timezone: true },
  })
  const toIso = localTodayIso(cfg?.timezone)
  const fromIso = addDaysIso(toIso, -days)

  const rows = await db.query.intervalsIcuWorkouts.findMany({
    where: and(
      userLiveWorkouts(user.id),
      gte(schema.intervalsIcuWorkouts.workoutDate, fromIso),
      lte(schema.intervalsIcuWorkouts.workoutDate, toIso),
    ),
    orderBy: [asc(schema.intervalsIcuWorkouts.workoutDate)],
  })

  const activities: Activity[] = rows.map((r) => r.payload as unknown as Activity)

  // --- Sport totals
  const totalsBySport = new Map<SportType, SportTotals>()
  for (const sport of ['swim', 'bike', 'run', 'strength', 'other'] as const) {
    totalsBySport.set(sport, {
      sport,
      sessions: 0,
      hours: 0,
      distanceKm: 0,
      avgHr: null,
      trainingLoad: 0,
    })
  }
  const hrSum = new Map<SportType, { sum: number; count: number }>()

  for (const a of activities) {
    const t = totalsBySport.get(a.sport)
    if (!t) continue
    t.sessions++
    t.hours += (a.durationSec ?? 0) / 3600
    t.distanceKm += (a.distanceM ?? 0) / 1000
    t.trainingLoad += a.trainingLoad ?? 0
    if (a.avgHr !== null) {
      const cur = hrSum.get(a.sport) ?? { sum: 0, count: 0 }
      cur.sum += a.avgHr
      cur.count++
      hrSum.set(a.sport, cur)
    }
  }
  for (const [sport, agg] of hrSum.entries()) {
    const t = totalsBySport.get(sport)
    if (t && agg.count > 0) t.avgHr = Math.round(agg.sum / agg.count)
  }

  // --- Weekly stacked load (training_load by sport per ISO week)
  const weekMap = new Map<string, WeekRow>()
  for (const a of activities) {
    if (!a.date) continue
    const monday = isoMonday(new Date(`${a.date}T00:00:00Z`))
    const w = weekMap.get(monday) ?? {
      weekStart: monday,
      swim: 0,
      bike: 0,
      run: 0,
      strength: 0,
      other: 0,
      total: 0,
    }
    const load = a.trainingLoad ?? 0
    // Only the tri sports + strength get their own stack; ski, climbing,
    // basketball etc. fold into `other` (indexing w[a.sport] gave NaN).
    const bucket = a.sport === 'swim' || a.sport === 'bike' || a.sport === 'run' || a.sport === 'strength' ? a.sport : 'other'
    w[bucket] += load
    w.total += load
    weekMap.set(monday, w)
  }
  const weeks: WeekRow[] = [...weekMap.values()].sort((a, b) =>
    a.weekStart < b.weekStart ? -1 : 1,
  )

  // --- Form curve: gap-free daily CTL/ATL/TSB from the shared fitness series
  // (wellness ctl/atl → per-activity icu_ctl/atl → EWMA seeded from intervals,
  // decayed to today). Same source the training-status band, race progress and
  // Home read, so the numbers agree across cards.
  const form: FormPoint[] = (await loadFitnessSeries(user.id, fromIso, toIso)).map((p) => ({
    date: p.date,
    atl: p.atl,
    ctl: p.ctl,
    tsb: p.tsb,
    load: p.load,
    projected: p.isProjection,
  }))

  // --- 12-week heatmap (day → primary sport + load)
  type HeatCell = { date: string; sport: SportType | null; load: number; count: number }
  const heatMap = new Map<string, HeatCell>()
  for (const a of activities) {
    if (!a.date) continue
    const cur = heatMap.get(a.date) ?? { date: a.date, sport: null, load: 0, count: 0 }
    cur.load += a.trainingLoad ?? 0
    cur.count++
    // Pick sport with highest load on that day
    if (cur.sport === null || (a.trainingLoad ?? 0) > 0) cur.sport = a.sport
    heatMap.set(a.date, cur)
  }
  const heatmap: HeatCell[] = [...heatMap.values()]

  return {
    rangeDays: days,
    from: fromIso,
    to: toIso,
    totals: [...totalsBySport.values()],
    weeks,
    form,
    heatmap,
  }
})
