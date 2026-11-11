import { z } from 'zod/v4'
import { defineTool } from '../types'
import { FORM_ZONE_LABEL, formZone } from '../../../../shared/formZones'
import { loadRatio, ratioFlag, ratioZone, RATIO_ZONE_LABEL, weeklyLoads } from '../../../../shared/loadRatio'
import { addDays, clip, compact, daysBetween, mondayOf, round } from '../format'

/** Form band from the shared zones (shared/formZones.ts), so the coach and the app use the same words. */
export function tsbBand(tsb: number): string {
  return FORM_ZONE_LABEL[formZone(tsb)].toLowerCase()
}

const BUCKETS = ['swim', 'bike', 'run'] as const

export const getFitness = defineTool({
  name: 'get_fitness',
  kind: 'read',
  description:
    'Training load and form: current CTL (fitness), ATL (fatigue), TSB (form) with a band, ramp rate, the week-vs-usual-week ratio ' +
    '(ATL ÷ CTL, the same number as the app\'s Fitness dial: below 0.8 lighter than usual, 0.8-1.3 usual, 1.3-1.5 big jump, above 1.5 very big jump; ' +
    'a size-of-change guide, not an injury-risk line), weekly hours and load by sport for the last `weeks` weeks, and upcoming races ' +
    'with days to go. CTL/ATL come from intervals.icu daily wellness when present (the app\'s single fitness source).',
  input: z.object({
    weeks: z.number().int().min(1).max(26).optional().describe('Weekly table length (default 8).'),
  }),
  async handler(input, { data }) {
    const weeks = input.weeks ?? 8
    const to = data.today
    const firstMonday = addDays(mondayOf(to), -7 * (weeks - 1))
    const from = firstMonday < addDays(to, -28) ? firstMonday : addDays(to, -28)
    const [series, activities, races] = await Promise.all([
      data.getFitnessSeries(from, to),
      data.listActivities({ from: firstMonday, to }),
      data.listRaces(to),
    ])
    const real = series.filter((p) => !p.isProjection)
    const last = real.at(-1) ?? series.at(-1)
    // One calculation with the app's dial: EWMA ATL ÷ CTL from the same series (shared/loadRatio.ts).
    const acr = last ? loadRatio(last.atl, last.ctl) : null
    const loads = last && acr != null ? weeklyLoads(last.atl, last.ctl) : null
    const ctl28ago = series.find((p) => p.date === addDays(to, -28))?.ctl ?? null

    const weekRows: (string | number | null)[][] = []
    for (let k = 0; k < weeks; k++) {
      const start = addDays(firstMonday, 7 * k)
      const end = addDays(start, 6)
      const acts = activities.filter((r) => r.activity.date >= start && r.activity.date <= end)
      const hours = (s?: string) =>
        round(
          acts
            .filter((r) => (s ? r.activity.sport === s : !(BUCKETS as readonly string[]).includes(r.activity.sport)))
            .reduce((a, r) => a + (r.activity.movingTimeSec ?? r.activity.durationSec ?? 0), 0) / 3600,
          1,
        )
      const ctlEnd = series.filter((p) => p.date <= end).at(-1)?.ctl ?? null
      weekRows.push([
        start,
        hours('swim'),
        hours('bike'),
        hours('run'),
        hours(),
        Math.round(acts.reduce((a, r) => a + (r.activity.trainingLoad ?? 0), 0)),
        acts.length,
        round(ctlEnd),
      ])
    }

    return compact({
      asOf: last?.date ?? null,
      current: last
        ? {
            ctl: round(last.ctl, 1),
            atl: round(last.atl, 1),
            tsb: round(last.tsb, 1),
            band: tsbBand(last.tsb),
            rampRate: round(last.rampRate, 1),
            ctlChange28d: ctl28ago != null ? round(last.ctl - ctl28ago, 1) : null,
            source: last.source,
          }
        : null,
      // `acuteChronic` keeps its key for older prompts: it is the same ATL ÷ CTL ratio the app shows as "week vs usual".
      acuteChronic:
        acr != null && loads
          ? { ratio: round(acr, 2), zone: RATIO_ZONE_LABEL[ratioZone(acr) as keyof typeof RATIO_ZONE_LABEL], flag: ratioFlag(acr), weekPace: loads.weekPace, usualWeek: loads.usualWeek }
          : null,
      weekly: {
        cols: ['weekStart', 'swimH', 'bikeH', 'runH', 'otherH', 'load', 'sessions', 'ctlEnd'],
        rows: weekRows,
      },
      races: races.slice(0, 4).map((r) => ({ ...r, notes: clip(r.notes, 120), daysToGo: daysBetween(to, r.date) })),
    })
  },
})
