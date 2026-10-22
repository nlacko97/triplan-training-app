import { z } from 'zod/v4'
import { defineTool } from '../types'
import { activityId } from '../inputs'
import { compact, pacePer100 } from '../format'
import { extractStreams, structureHint } from '../streams'
import { buildSwimSets, restsFromStreams } from '../swimSets'

export const getSwimSets = defineTool({
  name: 'get_swim_sets',
  kind: 'read',
  description:
    'Break pool swims into reps: distance, time, pace/100 m, rest after, 100 m splits as "time/strokes", strokes per length ' +
    '(and on length 1), stroke rate (arm cycles/min) and distance per stroke. Long main sets (6+ equal reps) are summarised by thirds. ' +
    "Pass up to 3 ids to compare (e.g. today's swim and last week's). " +
    'Rules: judge pacing on 100 m splits, not single lengths (±3-8 s noise); length 1 after a rest is 1-2 strokes cheaper from the push-off; ' +
    'drill-mode reps have no stroke data; if `warning` is set, trust rep totals only; there is no HR in the pool. ' +
    'CSS from a 400/100 test = (t400 - t100) / 3; aerobic sets sit at about CSS + 8-15 s/100 m.',
  input: z.object({
    ids: z.array(activityId).min(1).max(3),
  }),
  async handler(input, { data }) {
    const metrics = await data.getMetrics()
    const css = metrics.cssSecondsPer100m ?? null
    const swims = await Promise.all(
      input.ids.map(async (id) => {
        const rec = await data.getActivity(id)
        if (!rec) return { id, error: 'not found for this athlete' }
        const swim = rec.fit?.status === 'ok' ? rec.fit.swim : null
        if (rec.activity.sport !== 'swim' || !swim?.lengths.length) {
          return { id, date: rec.activity.date, error: 'no per-length data (not a pool swim, or FIT not parsed yet)' }
        }
        const pool = swim.poolLengthM ?? rec.activity.swimPoolLengthM ?? 50
        const raw = await data.getStreams(id, ['time', 'distance'])
        const f = raw ? extractStreams(raw) : null
        const rests = f?.distance ? restsFromStreams(f.time, f.distance, pool) : new Map<number, number>()
        return {
          id,
          date: rec.activity.date,
          title: rec.activity.title,
          intervalsSummary: structureHint('swim', rec.activity.title, rec.intervalSummary),
          ...buildSwimSets(swim.lengths, pool, rests),
        }
      }),
    )
    return compact({
      css: css ? { pace: pacePer100(css), testDate: metrics.cssTestDate, aerobicBand: `${pacePer100(css + 8)}–${pacePer100(css + 15)}` } : null,
      swims,
    })
  },
})
