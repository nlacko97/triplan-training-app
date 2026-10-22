import { z } from 'zod/v4'
import { defineTool } from '../types'
import { addDays, clip, compact, daysBetween, mondayOf, round } from '../format'

export function tsbBand(tsb: number): string {
  if (tsb > 15) return 'very fresh (detraining drift if sustained)'
  if (tsb > 5) return 'fresh'
  if (tsb >= -10) return 'neutral'
  if (tsb >= -20) return 'productive strain'
  return 'high strain / overreach risk'
}

export function acrFlag(acr: number): string {
  if (acr < 0.8) return 'below 0.8: detraining'
  if (acr <= 1.3) return 'in 0.8-1.3'
  if (acr <= 1.5) return '1.3-1.5: loading'
  return 'above 1.5: spike'
}

const BUCKETS = ['swim', 'bike', 'run'] as const

export const getFitness = defineTool({
  name: 'get_fitness',
  kind: 'read',
  description:
    'Training load and form: current CTL (fitness), ATL (fatigue), TSB (form) with a band, ramp rate, acute:chronic ratio ' +
    '(7-day load ÷ 28-day load/4, target 0.8-1.3), weekly hours and load by sport for the last `weeks` weeks, and upcoming races ' +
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
    const sumLoad = (fromIso: string) => series.filter((p) => p.date >= fromIso && p.date <= to).reduce((a, p) => a + p.load, 0)
    const load7 = sumLoad(addDays(to, -6))
    const load28 = sumLoad(addDays(to, -27))
    const acr = load28 > 0 ? load7 / (load28 / 4) : null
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
      acuteChronic: acr != null ? { ratio: round(acr, 2), flag: acrFlag(acr), load7d: Math.round(load7), load28d: Math.round(load28) } : null,
      weekly: {
        cols: ['weekStart', 'swimH', 'bikeH', 'runH', 'otherH', 'load', 'sessions', 'ctlEnd'],
        rows: weekRows,
      },
      races: races.slice(0, 4).map((r) => ({ ...r, notes: clip(r.notes, 120), daysToGo: daysBetween(to, r.date) })),
    })
  },
})
