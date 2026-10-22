import { z } from 'zod/v4'
import { defineTool, type ActivityRecord } from '../types'
import { activityId } from '../inputs'
import { addDays, clip, compact, isNum, minutes, round } from '../format'
import { looksStructured, structureHint } from '../streams'
import { intensityCell } from './activities'

const tokens = (s: string | null | undefined) =>
  new Set(
    (s ?? '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 2 && !/^(morning|afternoon|evening|lunch|night)$/.test(t)),
  )

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0
  let inter = 0
  for (const t of a) if (b.has(t)) inter++
  return inter / (a.size + b.size - inter)
}

const ratio = (a: number | null | undefined, b: number | null | undefined) =>
  isNum(a) && isNum(b) && a > 0 && b > 0 ? Math.min(a, b) / Math.max(a, b) : null

/** "5x 1km 160bpm" → "5x1km": the rep pattern without the HR/pace tail. */
export function repPattern(summary: string[] | null): string | null {
  for (const s of summary ?? []) {
    const m = s.match(/(\d+)\s*x\s*([\d.]+\s*(?:km|m|s|min|h)?)/i)
    if (m && Number(m[1]) >= 2) return `${m[1]}x${m[2]!.replace(/\s+/g, '')}`.toLowerCase()
  }
  return null
}

/** 0..1 similarity of `b` to the target `a` (same sport assumed). */
export function similarity(a: ActivityRecord, b: ActivityRecord): number {
  const A = a.activity
  const B = b.activity
  const dur = ratio(A.movingTimeSec ?? A.durationSec, B.movingTimeSec ?? B.durationSec) ?? 0
  const dist = ratio(A.distanceM, B.distanceM)
  const structA = looksStructured(A.title, a.intervalSummary)
  const structB = looksStructured(B.title, b.intervalSummary)
  const pa = repPattern(a.intervalSummary)
  let score =
    0.35 * dur +
    0.25 * (dist ?? dur) +
    0.15 * (structA === structB ? 1 : 0) +
    0.1 * (!!A.isTrainer === !!B.isTrainer ? 1 : 0) +
    0.15 * jaccard(tokens(A.title), tokens(B.title))
  if (structA && pa && pa === repPattern(b.intervalSummary)) score += 0.2
  return Math.min(1, score)
}

export const findSimilarSessions = defineTool({
  name: 'find_similar_sessions',
  kind: 'read',
  description:
    'Find earlier sessions most like a given one (same sport; similar duration, distance, interval structure, indoor/outdoor and title), ' +
    'with the deltas that matter for progress: pace or power, avg HR and efficiency factor against the target session. ' +
    'Use it for "compare to last time" and "am I getting fitter at the same effort". ' +
    'Compare like with like: a hot, hilly or tired day explains a lot of the gap.',
  input: z.object({
    id: activityId,
    limit: z.number().int().min(1).max(10).optional().describe('How many matches (default 5).'),
    days_back: z.number().int().min(14).max(730).optional().describe('How far back to look (default 365).'),
  }),
  async handler(input, { data }) {
    const target = await data.getActivity(input.id)
    if (!target) return { error: `No activity ${input.id} for this athlete.` }
    const A = target.activity
    const from = addDays(A.date, -(input.days_back ?? 365))
    const pool = (await data.listActivities({ from, to: A.date, sport: A.sport })).filter(
      (r) => r.externalId !== target.externalId && (r.activity.durationSec ?? 0) > 0,
    )
    const ranked = pool
      .map((r) => ({ r, score: similarity(target, r) }))
      .filter((x) => x.score >= 0.55)
      .sort((x, y) => y.score - x.score)
      .slice(0, input.limit ?? 5)

    const swim = A.sport === 'swim'
    const view = (r: ActivityRecord) => {
      const a = r.activity
      return {
        id: r.externalId,
        date: a.date,
        title: clip(a.title, 40),
        min: minutes(a.movingTimeSec ?? a.durationSec),
        km: a.distanceM ? round(a.distanceM / 1000, 2) : null,
        intensity: intensityCell(a),
        hr: swim ? null : round(a.avgHr),
        ef: swim ? null : round(a.efficiencyFactor, 2),
        load: round(a.trainingLoad),
        rpe: a.perceivedExertion,
        structure: clip(structureHint(a.sport, a.title, r.intervalSummary)?.[0], 40),
        indoor: a.isTrainer || null,
        tempC: round(a.avgTempC),
      }
    }
    return compact({
      target: view(target),
      matches: ranked.map(({ r, score }) => {
        const b = r.activity
        return {
          ...view(r),
          score: round(score, 2),
          vsTarget: {
            paceSecPerKm: A.sport === 'run' && A.paceSecondsPerKm && b.paceSecondsPerKm ? Math.round(b.paceSecondsPerKm - A.paceSecondsPerKm) : null,
            pacePer100: swim && A.paceSecondsPerKm && b.paceSecondsPerKm ? round((b.paceSecondsPerKm - A.paceSecondsPerKm) / 10, 1) : null,
            npW: A.weightedAvgPower && b.weightedAvgPower ? Math.round(b.weightedAvgPower - A.weightedAvgPower) : null,
            hr: !swim && A.avgHr && b.avgHr ? Math.round(b.avgHr - A.avgHr) : null,
          },
        }
      }),
      note: 'vsTarget = match minus target (negative pace = the match was faster)',
      searched: pool.length,
    })
  },
})
