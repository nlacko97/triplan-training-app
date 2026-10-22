import { z } from 'zod/v4'
import { defineTool, type ActivityRecord } from '../types'
import { resolveWindow, sport, windowInput } from '../inputs'
import { clip, compact, km, minutes, paceFor, round } from '../format'
import type { Activity } from '../../sync/normalize'
import { structureHint } from '../streams'

const MAX_ROWS = 60

/** Pace for run/swim, power for bike: the one intensity number a list row needs. */
export function intensityCell(a: Activity): string | null {
  if (a.sport === 'bike') {
    const np = a.weightedAvgPower ?? null
    const avg = a.avgPower ?? null
    if (np || avg) return `${avg ?? '–'}W avg/${np ?? '–'} NP`
    return a.avgSpeed ? `${round(a.avgSpeed * 3.6, 1)} km/h` : null
  }
  if (a.sport === 'run') {
    const pace = paceFor('run', a.paceSecondsPerKm)
    const gap = a.gradeAdjustedPaceSecondsPerKm
    return pace && gap && Math.abs(gap - (a.paceSecondsPerKm ?? 0)) >= 5 ? `${pace} (GAP ${paceFor('run', gap)})` : pace
  }
  if (a.sport === 'swim') return paceFor('swim', a.paceSecondsPerKm)
  return null
}

export function activityRow(r: ActivityRecord): (string | number | null)[] {
  const a = r.activity
  const flags = [a.isRace ? 'race' : null, a.isTrainer ? 'indoor' : null].filter(Boolean).join(',')
  return [
    a.date,
    r.externalId,
    a.sport,
    clip(a.title, 40),
    minutes(a.movingTimeSec ?? a.durationSec),
    a.sport === 'swim' ? round(a.distanceM, -1) : km(a.distanceM),
    round(a.trainingLoad),
    // Wrist HR in water is unreliable: never show pool HR.
    a.sport === 'swim' ? null : round(a.avgHr),
    intensityCell(a),
    a.sport === 'bike' ? round(a.intensity, 2) : null,
    a.perceivedExertion ?? null,
    clip(structureHint(a.sport, a.title, r.intervalSummary)?.join('; '), 50),
    flags || null,
  ]
}

export const ACTIVITY_COLS = ['date', 'id', 'sport', 'title', 'min', 'km|m', 'load', 'hr', 'pace|power', 'IF', 'rpe', 'structure', 'flags']

export const getActivities = defineTool({
  name: 'get_activities',
  kind: 'read',
  description:
    "List the athlete's completed activities in a date window (default: last 14 days), newest last, with per-sport totals. " +
    'Each row: date, id (use with get_activity_detail / get_swim_sets), sport, title, moving minutes, distance (km; metres for swims), ' +
    'training load, avg HR (never for swims), pace or power, IF (bike), RPE 1-10, interval structure, flags. ' +
    'Use it first to find the session the athlete is talking about.',
  input: z.object({
    ...windowInput,
    sport: sport.optional().describe('Only this sport.'),
  }),
  async handler(input, { data }) {
    const w = resolveWindow(input, data.today, 14, 120)
    const records = await data.listActivities({ from: w.from, to: w.to, sport: input.sport })
    const totals: Record<string, { n: number; hours: number; km: number; load: number }> = {}
    for (const r of records) {
      const t = (totals[r.activity.sport] ??= { n: 0, hours: 0, km: 0, load: 0 })
      t.n++
      t.hours += (r.activity.movingTimeSec ?? r.activity.durationSec ?? 0) / 3600
      t.km += (r.activity.distanceM ?? 0) / 1000
      t.load += r.activity.trainingLoad ?? 0
    }
    for (const t of Object.values(totals)) {
      t.hours = round(t.hours, 1)!
      t.km = round(t.km, 1)!
      t.load = Math.round(t.load)
    }
    const shown = records.slice(-MAX_ROWS)
    return compact({
      window: w,
      totals,
      truncated: records.length > shown.length ? `showing the latest ${shown.length} of ${records.length}` : null,
      cols: ACTIVITY_COLS,
      rows: shown.map(activityRow),
    })
  },
})

