import { z } from 'zod/v4'
import { defineTool } from '../types'
import { isoDate } from '../inputs'
import { addDays, clip, compact, minutes, mondayOf, round, weekday } from '../format'

export const getWeekPlan = defineTool({
  name: 'get_week_plan',
  kind: 'read',
  description:
    'One training week (Mon-Sun) side by side: what was planned each day and what was actually done. Planned sessions come from ' +
    'the active plan (coach edits, removals and moves applied) and from notebook notes of kind agreed_plan / external_coach_plan ' +
    "that cover the week (many weekly plans live only there, e.g. a club coach's programme). " +
    'Pass any date in the week; defaults to the current week. Plan session `id`s are what propose_plan_changes refers to.',
  input: z.object({
    week_of: isoDate.optional().describe('Any day of the week to show (default: today).'),
  }),
  async handler(input, { data }) {
    const from = mondayOf(input.week_of ?? data.today)
    const to = addDays(from, 6)
    const [plan, acts, notes] = await Promise.all([
      data.getPlanWindow(from, to),
      data.listActivities({ from, to }),
      data.listNotes({ kinds: ['agreed_plan', 'external_coach_plan'] }),
    ])
    const covering = notes.filter(
      (n) => (n.effectiveDate ?? n.createdAt.slice(0, 10)) <= to && (n.expiresAt === null || n.expiresAt >= from),
    )

    const days = Array.from({ length: 7 }, (_, i) => {
      const date = addDays(from, i)
      const planned = (plan?.sessions ?? [])
        .filter((s) => s.date === date)
        .map((s) => `${s.type} ${s.durationMin ?? '?'}' ${clip(s.title, 40)}${s.moved ? ' (moved)' : ''}`)
      const done = acts
        .filter((r) => r.activity.date === date)
        .map((r) => {
          const a = r.activity
          const dist = a.sport === 'swim' ? `${round(a.distanceM)}m` : a.distanceM ? `${round(a.distanceM / 1000, 1)}km` : ''
          return `${a.sport} ${minutes(a.movingTimeSec ?? a.durationSec)}' ${dist} L${round(a.trainingLoad) ?? '–'} [${r.externalId}]`.replace('  ', ' ')
        })
      return [date, weekday(date), planned.join('; ') || null, done.join('; ') || null, date > data.today ? 'future' : null]
    })

    const plannedMin = (plan?.sessions ?? []).reduce((a, s) => a + (s.durationMin ?? 0), 0)
    const doneMin = acts.reduce((a, r) => a + (r.activity.movingTimeSec ?? r.activity.durationSec ?? 0) / 60, 0)

    return compact({
      week: { from, to, today: data.today },
      plan: plan
        ? {
            name: plan.plan.name,
            weeks: plan.weeks,
            plannedMinutes: plannedMin,
            sessions: plan.sessions.map((s) => ({
              id: s.id,
              key: s.sessionKey,
              date: s.date,
              type: s.type,
              title: s.title,
              min: s.durationMin,
              workout: clip(s.workoutText ?? s.description, 160),
            })),
          }
        : { none: 'no active app plan covers this week' },
      notebookPlans: covering.map((n) => ({ id: n.id, kind: n.kind, title: n.title, effective: n.effectiveDate, body: clip(n.body, 1500) })),
      done: {
        minutes: Math.round(doneMin),
        load: Math.round(acts.reduce((a, r) => a + (r.activity.trainingLoad ?? 0), 0)),
        sessions: acts.length,
      },
      days: { cols: ['date', 'dow', 'planned', 'done', 'state'], rows: days },
    })
  },
})
