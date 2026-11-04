import { z } from 'zod/v4'
import { defineTool } from '../types'
import { activityId } from '../inputs'
import { clip, clock, compact, km, paceFor, round } from '../format'
import { extractStreams, looksStructured, structureHint, summarizeStreams } from '../streams'
import { buildReps, lapsFromFit } from '../reps'
import { segmentStats } from '../segments'
import type { DurabilityRecord } from '../../durability/types'

function durabilityView(rec: DurabilityRecord | undefined) {
  if (!rec || rec.status !== 'ok') return null
  return {
    decouplingPct: round(rec.decouplingPct, 1),
    fadeAtMatchedHrPct: round(rec.fadeAtMatchedHr?.pct ?? null, 1),
    hrDriftAtMatchedOutputBpm: round(rec.hrDriftAtMatchedOutput?.bpm ?? null, 1),
    durabilityIndex: round(rec.durabilityIndex?.ratio ?? null, 3),
    cadenceFadePct: round(rec.cadenceFade?.pct ?? null, 1),
    kj: rec.kj?.filter((b) => b.best5 || b.best20).map((b) => ({ afterKj: b.kj, best5m: b.best5, best20m: b.best20 })),
    flags: rec.flags,
    note: 'post-warm-up, moving samples only (durability engine)',
  }
}

export const getActivityDetail = defineTool({
  name: 'get_activity_detail',
  kind: 'read',
  description:
    'Deep-dive one activity: summary numbers, the work reps of an interval session (`reps`: per-rep time, distance, pace or ' +
    'power, avg and max HR, rest; `maxHrInReps` is the peak HR inside the reps, `summary.hr.max` is the whole session; quote rep numbers only from here), plus a stream analysis (moving-pace splits, time in zones, aerobic decoupling, ' +
    'elevation sanity, best power 1-60 min for rides). ' +
    'Rules: only quote decoupling when `decoupling.reliable` is true (it is false for interval/structured sessions, ' +
    'stop-heavy or hilly runs, short sessions). If `elevation.warning` is set, do not grade-adjust. ' +
    'On hilly rides judge steadiness by VI, not power variability. Swims carry no HR (wrist HR in water is unreliable): ' +
    'use get_swim_sets for pool reps. `athleteFeedback` is what the athlete said afterwards (RPE 1-10, how it felt): weigh it ' +
    'above your own reading of the numbers.',
  input: z.object({
    id: activityId,
    streams: z.boolean().optional().describe('Fetch and analyse 1 Hz streams (default true; slower, uses intervals.icu).'),
  }),
  async handler(input, { data }) {
    const rec = await data.getActivity(input.id)
    if (!rec) return { error: `No activity ${input.id} for this athlete. Use get_activities to find ids.` }
    const a = rec.activity
    const swim = a.sport === 'swim'
    const structured = looksStructured(a.title, rec.intervalSummary)

    const summary = {
      moving: clock(a.movingTimeSec),
      elapsed: a.elapsedTimeSec && a.movingTimeSec && a.elapsedTimeSec - a.movingTimeSec > 60 ? clock(a.elapsedTimeSec) : null,
      distance: swim ? `${round(a.distanceM)} m` : a.distanceM ? `${km(a.distanceM, 2)} km` : null,
      load: round(a.trainingLoad),
      pace: a.sport === 'run' || swim ? paceFor(a.sport, a.paceSecondsPerKm) : null,
      gap: a.sport === 'run' ? paceFor('run', a.gradeAdjustedPaceSecondsPerKm) : null,
      speedKmh: a.sport === 'bike' && a.avgSpeed ? round(a.avgSpeed * 3.6, 1) : null,
      hr: swim ? null : { avg: round(a.avgHr), max: round(a.maxHr) },
      power:
        a.avgPower || a.weightedAvgPower
          ? {
              avg: round(a.avgPower),
              np: round(a.weightedAvgPower),
              vi: a.avgPower && a.weightedAvgPower ? round(a.weightedAvgPower / a.avgPower, 2) : null,
              ftpAtTime: a.ftpAtTime,
            }
          : null,
      IF: a.sport === 'bike' ? round(a.intensity, 2) : null,
      cadence: round(a.avgCadence),
      efficiencyFactor: swim ? null : round(a.efficiencyFactor, 2),
      rpe: a.perceivedExertion,
      feel: a.feel,
      trainingEffect: a.trainingEffectAerobic != null ? `${a.trainingEffectAerobic} aer / ${a.trainingEffectAnaerobic ?? '–'} anaer` : null,
      runForm:
        a.sport === 'run' && a.groundContactMs
          ? { gctMs: a.groundContactMs, gctBalanceLeftPct: a.groundContactBalancePct, voMm: a.verticalOscillationMm, stepM: a.stepLengthM, runPowerW: a.runPowerW }
          : null,
      swim: swim
        ? { poolM: a.swimPoolLengthM, strokesPerLength: a.swimStrokesPerLength, secPerLength: a.swimSecPerLength, swolf: a.swolf }
        : null,
      tempC: round(a.avgTempC),
      sweatLossMl: a.estSweatLossMl,
      flags: [a.isRace && 'race', a.isTrainer && 'indoor'].filter(Boolean),
    }

    let streams: unknown = null
    let fields: ReturnType<typeof extractStreams> = null
    if (input.streams !== false && !swim && a.sport !== 'strength') {
      const raw = await data.getStreams(input.id)
      fields = raw ? extractStreams(raw) : null
      streams = fields
        ? summarizeStreams(fields, {
            sport: a.sport,
            metrics: await data.getMetrics(),
            structured,
            isTrainer: !!a.isTrainer,
            deviceGainM: a.elevationGainM,
          })
        : { unavailable: 'no streams (intervals.icu not connected or no recording); use the summary numbers' }
    }

    // Work reps: intervals.icu's interval detection, else the watch's laps.
    let reps = null
    if (a.sport === 'run' || a.sport === 'bike' || a.sport === 'swim') {
      const m = await data.getMetrics()
      const thresholds = {
        ftp: a.ftpAtTime ?? m.ftpWatts ?? null,
        thresholdSpeed:
          a.sport === 'swim'
            ? m.cssSecondsPer100m ? 100 / m.cssSecondsPer100m : null
            : m.thresholdPacePerKmSeconds ? 1000 / m.thresholdPacePerKmSeconds : null,
      }
      const icu = await data.getLaps(input.id)
      const stats = fields ? (l: { start: number; end: number }) => segmentStats(fields!, l.start, l.end) : undefined
      reps = icu.length ? buildReps(icu, a.sport, 'intervals.icu', thresholds, stats) : null
      const fitLaps = rec.fit?.status === 'ok' ? rec.fit.laps : null
      if (!reps && fitLaps?.length) reps = buildReps(lapsFromFit(fitLaps), a.sport, 'watch laps', thresholds, stats)
    }
    if (reps && streams && typeof streams === 'object' && 'splits' in streams && streams.splits) {
      ;(streams.splits as Record<string, unknown>).note = 'auto distance splits, NOT reps: see `reps`'
    }

    const durability = durabilityView((await data.getDurability([input.id])).get(input.id))
    const feedback = (await data.listFeedback([input.id])).get(input.id)

    return compact({
      id: rec.externalId,
      date: a.date,
      sport: a.sport,
      title: a.title,
      description: clip(a.description, 400),
      structure: structureHint(a.sport, a.title, rec.intervalSummary),
      structured,
      summary,
      reps,
      streams,
      durability,
      athleteFeedback: feedback ? { rpe: feedback.rpe, howItFelt: feedback.note } : null,
      debrief: feedback?.debrief ?? null,
      hints: swim ? ['pool swim: call get_swim_sets for reps, 100 m splits and stroke counts'] : null,
    })
  },
})
