import { z } from 'zod/v4'
import { defineTool } from '../types'
import { activityId } from '../inputs'
import { clock, compact, round } from '../format'
import { extractStreams } from '../streams'
import { lapsFromFit } from '../reps'
import { aggregate, segmentStats, segmentView, type SegmentStats } from '../segments'
import { detectWork } from '../../replay/analysis'
import type { ReplayLap } from '../../replay/types'

const range = z.object({
  label: z.string().max(40).optional(),
  fromMin: z.number().min(0).optional().describe('Start, minutes from the start of the recording.'),
  toMin: z.number().min(0).optional().describe('End, minutes from the start of the recording.'),
  fromKm: z.number().min(0).optional().describe('Start, km into the activity (use instead of fromMin/toMin).'),
  toKm: z.number().min(0).optional().describe('End, km into the activity.'),
})

export const getActivitySegments = defineTool({
  name: 'get_activity_segments',
  kind: 'read',
  description:
    'Measure parts of one activity from its 1 Hz streams: per segment time, distance, pace (or speed), avg HR, MAX HR, ' +
    'HR over the last 30 s, avg and peak power, cadence, plus an aggregate. Use it for questions the summary cannot answer, ' +
    'e.g. "max HR in the threshold reps" (selection "work"), "HR at the end of each rep", "peak power of the climbs", ' +
    '"what was my HR in the last 5 km" (selection "ranges"). `selection`: "work" = the work reps only (default), ' +
    '"laps" = every lap incl. recoveries, "ranges" = windows you give in `ranges` (minutes or km). ' +
    'Always report the whole-session max HR separately from the reps\' max HR (`session.maxHr`): they often differ ' +
    '(warm-up, a final sprint). Not for swims (no wrist HR in water: use get_swim_sets).',
  input: z.object({
    id: activityId,
    selection: z.enum(['work', 'laps', 'ranges']).optional(),
    ranges: z.array(range).min(1).max(12).optional(),
  }),
  async handler(input, { data }) {
    const rec = await data.getActivity(input.id)
    if (!rec) return { error: `No activity ${input.id} for this athlete. Use get_activities to find ids.` }
    const a = rec.activity
    if (a.sport === 'swim') return { error: 'Swims have no usable HR or power streams. Use get_swim_sets for pool reps.' }
    const raw = await data.getStreams(input.id)
    const fields = raw ? extractStreams(raw) : null
    if (!fields) return { error: 'No streams for this activity (intervals.icu not connected, Garmin FIT missing, or no recording).' }

    const selection = input.selection ?? (input.ranges?.length ? 'ranges' : 'work')
    const wholeSession = segmentStats(fields, 0, fields.time[fields.time.length - 1]! + 1)

    let windows: Array<{ label: string; start: number; end: number }> = []
    let source = 'ranges you asked for'
    if (selection === 'ranges') {
      if (!input.ranges?.length) return { error: 'selection "ranges" needs a `ranges` array.' }
      for (const [i, r] of input.ranges.entries()) {
        let start: number
        let end: number
        if (r.fromKm != null || r.toKm != null) {
          if (!fields.distance) return { error: 'This recording has no distance stream; give ranges in minutes.' }
          const idx = (km: number) => {
            const target = km * 1000
            const j = fields.distance!.findIndex((d) => d >= target)
            return j < 0 ? fields.time[fields.time.length - 1]! : fields.time[j]!
          }
          start = idx(r.fromKm ?? 0)
          end = r.toKm != null ? idx(r.toKm) : fields.time[fields.time.length - 1]!
        } else {
          start = (r.fromMin ?? 0) * 60
          end = r.toMin != null ? r.toMin * 60 : fields.time[fields.time.length - 1]!
        }
        if (end <= start) return { error: `range ${i + 1}: end must be after start.` }
        windows.push({ label: r.label ?? `range ${i + 1}`, start, end })
      }
    } else {
      let laps: ReplayLap[] = await data.getLaps(input.id)
      source = 'intervals.icu laps'
      const fitLaps = rec.fit?.status === 'ok' ? rec.fit.laps : null
      if (!laps.length && fitLaps?.length) {
        laps = lapsFromFit(fitLaps)
        source = 'watch laps'
      }
      if (!laps.length) return { error: 'No laps for this activity. Use selection "ranges" with minutes or km.' }
      const sport = a.sport === 'bike' ? 'bike' : 'run'
      const work = selection === 'work' ? detectWork(laps, sport).work : laps.map((_, i) => i)
      if (!work.length) return { error: 'No structured work reps found. Try selection "laps" or "ranges".' }
      windows = work.slice(0, 30).map((i, n) => ({
        label: selection === 'work' ? `rep ${n + 1}` : `lap ${i + 1}${laps[i]!.type && laps[i]!.type !== 'LAP' ? ` (${laps[i]!.type.toLowerCase()})` : ''}`,
        start: laps[i]!.start,
        end: laps[i]!.end,
      }))
    }

    const measured = windows
      .map((w) => ({ w, s: segmentStats(fields, w.start, w.end) }))
      .filter((x): x is { w: (typeof windows)[number]; s: SegmentStats } => !!x.s)
    if (!measured.length) return { error: 'Those windows contain no samples.' }

    return compact({
      id: rec.externalId,
      title: a.title,
      selection,
      source,
      note: 'maxHr / endHr come from 1 Hz samples inside each window. HR lags on short reps (<2 min): endHr is the better read there.',
      segments: measured.map(({ w, s }) => ({
        label: w.label,
        at: `${clock(w.start)}–${clock(w.end)}`,
        ...segmentView(s, a.sport),
      })),
      aggregate: measured.length > 1 ? aggregate(measured.map((m) => m.s)) : undefined,
      session: wholeSession ? { maxHr: round(wholeSession.maxHr), avgHr: round(wholeSession.avgHr), avgW: round(wholeSession.avgPower) } : undefined,
    })
  },
})
