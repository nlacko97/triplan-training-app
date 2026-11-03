/**
 * The athlete's current training week and next session as JSON, for the
 * Claude Code "TriPlan week" mod (band above the prompt + side pane).
 *
 *   npx tsx server/scripts/next-session.ts --user <id> [--today YYYY-MM-DD]
 *
 * Reads through the coach-tools data layer, so the plan is the effective one
 * (coach edits, soft-deletes and moves applied) and "today" is the athlete's
 * local day. A session counts as done when an activity of a matching sport is
 * on the same date.
 */
import 'dotenv/config'
import { createCoachData } from '../services/coachTools/data'
import { addDays, mondayOf, weekday } from '../services/coachTools/format'
import type { ActivityRecord, PlanSessionLite } from '../services/coachTools/types'

type Status = 'done' | 'missed' | 'today' | 'upcoming'

export type WeekSession = {
  date: string
  dow: string
  type: string
  title: string
  min: number | null
  detail: string | null
  target: string | null
  status: Status
  /** intervals.icu external id of the matched activity, when done. */
  activity: string | null
}

export type WeekSnapshot = {
  generatedAt: string
  /** Host-local HH:MM of generatedAt, for display. */
  updated: string
  today: string
  plan: { name: string; weekNumber: number | null; phase: string | null; focus: string | null } | null
  week: { from: string; to: string; plannedMin: number; doneMin: number; doneLoad: number }
  sessions: WeekSession[]
  next: WeekSession | null
  /** Activities this week that no planned session claimed. */
  extra: { date: string; sport: string; min: number; activity: string }[]
  fitness: { ctl: number; atl: number; tsb: number } | null
  wellness: { date: string; hrv: number | null; rhr: number | null } | null
}

// Which activity sports can satisfy a planned session type.
const SPORTS_FOR: Record<string, string[]> = {
  run: ['run'],
  bike: ['bike'],
  swim: ['swim'],
  strength: ['strength'],
  brick: ['bike', 'run'],
  test: ['bike', 'run', 'swim'],
}

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function targetLine(t: Record<string, unknown> | undefined): string | null {
  if (!t) return null
  const parts = [t.heartRate, t.power, t.pacePerKm, t.zone].filter((v): v is string => typeof v === 'string' && v.length > 0)
  return parts.length ? parts.slice(0, 2).join(' · ') : null
}

function matchActivities(sessions: PlanSessionLite[], acts: ActivityRecord[]) {
  const used = new Set<string>()
  const matched = new Map<PlanSessionLite, ActivityRecord>()
  for (const s of sessions) {
    const sports = SPORTS_FOR[s.type] ?? []
    const hit = acts.find(
      (r) => r.activity.date === s.date && !used.has(r.externalId) && sports.includes(r.activity.sport),
    )
    if (hit) {
      used.add(hit.externalId)
      matched.set(s, hit)
    }
  }
  return { matched, used }
}

async function main() {
  const userId = arg('--user')
  if (!userId) throw new Error('--user <id> is required')
  const data = await createCoachData(userId, { today: arg('--today') })
  const today = data.today
  const from = mondayOf(today)
  const to = addDays(from, 6)

  const [plan, acts, fitness, wellness] = await Promise.all([
    data.getPlanWindow(from, to),
    data.listActivities({ from, to }),
    data.getFitnessSeries(addDays(today, -7), today),
    data.listWellness(addDays(today, -3), today),
  ])

  const planned = [...(plan?.sessions ?? [])].sort((a, b) => a.date.localeCompare(b.date))
  const { matched, used } = matchActivities(planned, acts)

  const sessions: WeekSession[] = planned.map((s) => {
    const hit = matched.get(s)
    const status: Status = hit ? 'done' : s.date < today ? 'missed' : s.date === today ? 'today' : 'upcoming'
    return {
      date: s.date,
      dow: weekday(s.date),
      type: s.type,
      title: s.title,
      min: s.durationMin,
      detail: s.workoutText ?? s.description,
      target: targetLine(s.target),
      status,
      activity: hit?.externalId ?? null,
    }
  })

  // Beyond this week: peek at next week so Sunday evening still has a "next".
  let next = sessions.find((s) => s.status === 'today' || s.status === 'upcoming') ?? null
  if (!next) {
    const ahead = await data.getPlanWindow(addDays(to, 1), addDays(to, 7))
    const s = ahead?.sessions.sort((a, b) => a.date.localeCompare(b.date))[0]
    if (s) {
      next = {
        date: s.date,
        dow: weekday(s.date),
        type: s.type,
        title: s.title,
        min: s.durationMin,
        detail: s.workoutText ?? s.description,
        target: targetLine(s.target),
        status: 'upcoming',
        activity: null,
      }
    }
  }

  const lastFit = fitness.filter((p) => !p.isProjection).at(-1)
  const lastWell = [...wellness]
    .sort((a, b) => a.date.localeCompare(b.date))
    .reverse()
    .find((w) => num(w.payload.hrvRmssd) != null || num(w.payload.restingHr) != null)
  const week = plan?.weeks[0]

  const snapshot: WeekSnapshot = {
    generatedAt: new Date().toISOString(),
    updated: new Date().toTimeString().slice(0, 5),
    today,
    plan: plan
      ? { name: plan.plan.name, weekNumber: week?.weekNumber ?? null, phase: week?.phase ?? null, focus: week?.focus ?? null }
      : null,
    week: {
      from,
      to,
      plannedMin: planned.reduce((a, s) => a + (s.durationMin ?? 0), 0),
      doneMin: Math.round(acts.reduce((a, r) => a + (r.activity.movingTimeSec ?? r.activity.durationSec ?? 0) / 60, 0)),
      doneLoad: Math.round(acts.reduce((a, r) => a + (r.activity.trainingLoad ?? 0), 0)),
    },
    sessions,
    next,
    extra: acts
      .filter((r) => !used.has(r.externalId))
      .map((r) => ({
        date: r.activity.date,
        sport: r.activity.sport,
        min: Math.round((r.activity.movingTimeSec ?? r.activity.durationSec ?? 0) / 60),
        activity: r.externalId,
      })),
    fitness: lastFit ? { ctl: Math.round(lastFit.ctl), atl: Math.round(lastFit.atl), tsb: Math.round(lastFit.tsb) } : null,
    wellness: lastWell
      ? { date: lastWell.date, hrv: num(lastWell.payload.hrvRmssd), rhr: num(lastWell.payload.restingHr) }
      : null,
  }
  console.log(JSON.stringify(snapshot))
}

main().then(
  () => process.exit(0),
  (e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  },
)
