import { and, eq, gte, lte, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { loadAthleteToday } from '../../utils/athlete-tz'
import { userLiveWorkouts } from '../../utils/workouts'
import { sessionLoad, type RuleSession } from '../../../shared/planRules'
import { loadFitnessSeries, projectFitness, type FitnessPoint } from '../insights/fitness'
import { mondayOf, outlineWeekLoads, rhythmDailyLoad, RHYTHM_DAYS } from '../insights/projection'
import { DEFAULT_LOAD_PER_MIN, loadPerMinute } from '../season/build'
import { loadActivePlanSessions } from './effective'
import { addDays, isoDate, parseISO } from './date'

/**
 * Where the week board's form (TSB) strip starts, and which days it should not
 * estimate from the plan. Pure core + a DB loader.
 *
 * The strip used to start every week, past or future, from today's CTL/ATL and
 * to count only the week's own sessions: an outline week (rolling plan, not
 * drafted yet) had no load, so it always read "fresh". Now:
 *   - seed = end-of-Sunday CTL/ATL before the week: actual data when that day
 *     is in the past, else projected from yesterday through the days between
 *     (effective plan sessions, the outline's weekly target for weeks without
 *     sessions, current rhythm outside the plan);
 *   - days before today use the load actually done;
 *   - an outline week with no sessions spreads its weekly target over its days.
 * Today stays on the board's own plan estimate (half done is still planned).
 */

export type WeekFormBasis = 'actual' | 'projected'

export type WeekForm = {
  weekStart: string
  /** CTL/ATL on the morning of `weekStart` (end of the Sunday before). */
  seed: { ctl: number; atl: number } | null
  seedBasis: WeekFormBasis | null
  /** Load per date that replaces the board's own estimate for that day. */
  loadByDate: Record<string, number>
  dayBasis: Record<string, 'actual' | 'outline'>
  /** The outline's weekly target as load, when the week has no sessions yet. */
  outlineLoad: number | null
}

export type WeekFormInput = {
  weekStart: string
  today: string
  /** End-of-day fitness series ending today (ascending). */
  history: Array<Pick<FitnessPoint, 'date' | 'ctl' | 'atl' | 'load'>>
  sessions: RuleSession[]
  planWindow: { startDate: string; endDate: string } | null
  /** Outline load per Monday-week (`outlineWeekLoads`). */
  outlineLoadByWeek: Map<string, number>
}

const isoAdd = (d: string, n: number) => isoDate(addDays(parseISO(d), n))
const round1 = (v: number) => Math.round(v * 10) / 10

export function buildWeekForm(input: WeekFormInput): WeekForm {
  const { weekStart, today, history, sessions, planWindow, outlineLoadByWeek } = input
  const byDate = new Map(history.map((p) => [p.date, p]))
  const dailyLoad = new Map(history.map((p) => [p.date, p.load]))

  // Planned load per day and which Monday-weeks have any sessions at all.
  const planned = new Map<string, number>()
  const weeksWithSessions = new Set<string>()
  for (const s of sessions) {
    if (s.type === 'rest') continue
    weeksWithSessions.add(mondayOf(s.scheduledDate))
    planned.set(s.scheduledDate, (planned.get(s.scheduledDate) ?? 0) + sessionLoad(s))
  }
  const inPlan = (d: string) => !!planWindow && d >= planWindow.startDate && d <= planWindow.endDate
  const outlineFor = (d: string) => {
    const wk = mondayOf(d)
    return inPlan(d) && !weeksWithSessions.has(wk) ? (outlineLoadByWeek.get(wk) ?? 0) : 0
  }
  const avg = rhythmDailyLoad(dailyLoad, today, RHYTHM_DAYS)
  /** Expected load for a day that hasn't happened yet. */
  const expected = (d: string) => {
    if (inPlan(d) && weeksWithSessions.has(mondayOf(d))) return planned.get(d) ?? 0
    const o = outlineFor(d)
    if (o > 0) return o / 7
    return inPlan(d) ? 0 : avg
  }

  /* seed */
  const sundayBefore = isoAdd(weekStart, -1)
  let seed: WeekForm['seed'] = null
  let seedBasis: WeekFormBasis | null = null
  if (sundayBefore < today) {
    const p = byDate.get(sundayBefore)
    if (p) {
      seed = { ctl: p.ctl, atl: p.atl }
      seedBasis = 'actual'
    }
  } else {
    // Project from yesterday's end-of-day: today counts what's done or planned, whichever is more.
    const start = byDate.get(isoAdd(today, -1))
    if (start) {
      const points = projectFitness({
        seed: { date: start.date, ctl: start.ctl, atl: start.atl },
        endDate: sundayBefore,
        loadForDate: (d) => (d === today ? Math.max(dailyLoad.get(d) ?? 0, expected(d)) : expected(d)),
      })
      const last = points[points.length - 1] ?? start
      seed = { ctl: round1(last.ctl), atl: round1(last.atl) }
      seedBasis = 'projected'
    }
  }

  /* per-day replacements inside the week */
  const loadByDate: Record<string, number> = {}
  const dayBasis: WeekForm['dayBasis'] = {}
  const weekOutline = outlineFor(weekStart)
  for (let i = 0; i < 7; i++) {
    const d = isoAdd(weekStart, i)
    if (d < today) {
      loadByDate[d] = Math.round(dailyLoad.get(d) ?? 0)
      dayBasis[d] = 'actual'
    } else if (weekOutline > 0) {
      loadByDate[d] = Math.round(weekOutline / 7)
      dayBasis[d] = 'outline'
    }
  }

  return {
    weekStart,
    seed,
    seedBasis,
    loadByDate,
    dayBasis,
    outlineLoad: weekOutline > 0 ? Math.round(weekOutline) : null,
  }
}

/** DB loader for the active plan. */
export async function loadWeekForm(userId: string, weekStart: string): Promise<WeekForm> {
  const db = useDb()
  const today = await loadAthleteToday(userId)
  const W = schema.intervalsIcuWorkouts
  const from = [isoAdd(weekStart, -1), isoAdd(today, -(RHYTHM_DAYS + 1))].sort()[0]!
  const lpmFrom = isoAdd(today, -84)
  const [history, { plan, sessions }, lpmRows] = await Promise.all([
    loadFitnessSeries(userId, from, today),
    loadActivePlanSessions(userId),
    db
      .select({
        date: W.workoutDate,
        load: sql<string | null>`${W.payload}->>'trainingLoad'`,
        sec: sql<string | null>`${W.payload}->>'durationSec'`,
      })
      .from(W)
      .where(and(userLiveWorkouts(userId), gte(W.workoutDate, lpmFrom), lte(W.workoutDate, today))),
  ])
  const weeks = plan
    ? await db.query.planWeeks.findMany({ where: eq(schema.planWeeks.planId, plan.id) })
    : []
  const lpm = lpmRows.length
    ? loadPerMinute(
        lpmRows.map((r, i) => ({
          externalId: String(i),
          date: String(r.date),
          sport: 'other',
          durationSec: r.sec == null ? null : Number(r.sec),
          trainingLoad: r.load == null ? null : Number(r.load),
        })),
        today,
      )
    : DEFAULT_LOAD_PER_MIN
  return buildWeekForm({
    weekStart,
    today,
    history,
    sessions: sessions.map((s) => ({
      id: s.id,
      type: s.type as RuleSession['type'],
      title: s.title,
      description: s.description,
      durationMin: s.durationMin,
      target: s.target as RuleSession['target'],
      scheduledDate: s.scheduledDate,
    })),
    planWindow: plan ? { startDate: plan.startDate, endDate: plan.endDate } : null,
    outlineLoadByWeek: plan ? outlineWeekLoads(plan.startDate, weeks, lpm) : new Map(),
  })
}
