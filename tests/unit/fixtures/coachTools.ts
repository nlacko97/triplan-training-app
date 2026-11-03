/**
 * Fixture athlete for the coach tool tests: an in-memory `CoachData` with a
 * few weeks of activities, synthetic 1 Hz streams, wellness, Garmin days,
 * metrics, a plan week and notebook notes. Today is 2026-10-22 (a Thursday).
 */
import type { Activity } from '../../../server/services/sync/normalize'
import type { FitSummary, FitSwimLength } from '../../../server/services/sync/fitSummary'
import type { FitnessPoint } from '../../../server/services/insights/fitness'
import type { ActivityRecord, CoachData, MetricsPayload, PlanWindow, WellnessDay } from '../../../server/services/coachTools/types'
import type { GarminDay } from '../../../shared/types/garmin'
import type { ApiNote } from '../../../shared/schemas/notes'
import { sportSettingsFromIntervals } from '../../../shared/workout/resolve'
import intervalsAthlete from './intervals-athlete.json'

export const TODAY = '2026-10-22'

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function activity(p: Partial<Activity> & Pick<Activity, 'externalId' | 'sport' | 'date'>): Activity {
  return {
    source: 'intervals.icu',
    rawSport: null,
    title: `${p.sport} session`,
    description: null,
    startTime: null,
    durationSec: 3600,
    movingTimeSec: 3600,
    elapsedTimeSec: 3600,
    distanceM: null,
    elevationGainM: null,
    elevationLossM: null,
    elevationSource: null,
    elevationGainIntervalsM: null,
    avgHr: null,
    maxHr: null,
    hrLoad: null,
    avgPower: null,
    weightedAvgPower: null,
    powerLoad: null,
    avgSpeed: null,
    paceSecondsPerKm: null,
    gradeAdjustedPaceSecondsPerKm: null,
    avgCadence: null,
    groundContactMs: null,
    groundContactBalancePct: null,
    verticalOscillationMm: null,
    verticalRatioPct: null,
    stepLengthM: null,
    runPowerW: null,
    trainingEffectAerobic: null,
    trainingEffectAnaerobic: null,
    primaryBenefit: null,
    estSweatLossMl: null,
    avgRespirationBpm: null,
    avgTempC: null,
    swimStrokesPerLength: null,
    swimSecPerLength: null,
    swolf: null,
    swimPoolLengthM: null,
    trainingLoad: 50,
    intensity: null,
    atl: null,
    ctl: null,
    tsb: null,
    ftpAtTime: null,
    estimatedFtp: null,
    wPrime: null,
    lthr: null,
    decoupling: null,
    efficiencyFactor: null,
    polarizationIndex: null,
    hrZoneTimesSec: null,
    powerZoneTimesSec: null,
    paceZoneTimesSec: null,
    calories: null,
    perceivedExertion: null,
    sessionRpe: null,
    feel: null,
    isRace: false,
    isTrainer: false,
    device: null,
    sourceApp: null,
    syncedAt: '2026-10-22T00:00:00Z',
    ...p,
  }
}

type StreamOpts = {
  seconds: number
  speed?: (t: number) => number
  hr?: (t: number) => number
  watts?: (t: number) => number
  altitude?: (t: number) => number
  altitudeKey?: 'fixed_altitude' | 'altitude'
}

/** intervals.icu-shaped streams: an array of { type, data }. */
export function streams(o: StreamOpts) {
  const time: number[] = []
  const vel: number[] = []
  const hr: number[] = []
  const dist: number[] = []
  const watts: number[] = []
  const alt: number[] = []
  let d = 0
  for (let t = 0; t <= o.seconds; t++) {
    const v = o.speed ? o.speed(t) : 0
    d += v
    time.push(t)
    vel.push(v)
    dist.push(d)
    hr.push(o.hr ? o.hr(t) : 0)
    if (o.watts) watts.push(o.watts(t))
    alt.push(o.altitude ? o.altitude(t) : 300 + Math.sin(t / 60) * 1.5)
  }
  const out: { type: string; data: number[] }[] = [
    { type: 'time', data: time },
    { type: 'velocity_smooth', data: vel },
    { type: 'distance', data: dist },
    { type: 'heartrate', data: hr },
    { type: o.altitudeKey ?? 'fixed_altitude', data: alt },
  ]
  if (o.watts) out.push({ type: 'watts', data: watts })
  return out
}

/** A pool swim: `reps` of `lengthsPerRep` 50 m lengths with `restSec` at the wall. */
export function poolSwim(reps: number, lengthsPerRep: number, secPerLength: number, restSec: number, strokes = 25) {
  const lengths: FitSwimLength[] = []
  const time: number[] = []
  const distance: number[] = []
  let t = 0
  let d = 0
  for (let r = 0; r < reps; r++) {
    for (let l = 0; l < lengthsPerRep; l++) {
      const sec = secPerLength + (r > reps / 2 ? 2 : 0)
      lengths.push({ sec, strokes: l === 0 ? strokes - 1 : strokes + (r > reps / 2 ? 2 : 0), stroke: 'freestyle' })
      for (let s = 0; s < sec; s++) {
        time.push(t++)
        d += 50 / sec
        distance.push(d)
      }
    }
    d = Math.round(d)
    for (let s = 0; s < restSec; s++) {
      time.push(t++)
      distance.push(d)
    }
  }
  return {
    fit: { status: 'ok', version: 2, swim: { poolLengthM: 50, lengths }, laps: null, runForm: null } as unknown as FitSummary,
    streams: [
      { type: 'time', data: time },
      { type: 'distance', data: distance },
    ],
  }
}

export const METRICS: MetricsPayload = {
  ftpWatts: 237,
  ftpTestDate: '2026-07-15',
  cssSecondsPer100m: 113,
  cssTestDate: '2026-09-29',
  thresholdPacePerKmSeconds: 286,
  easyPacePerKmSeconds: 375,
  maxHr: 192,
  hrZone4Bpm: 172,
  hrZones: [
    { name: 'Z1 · Recovery', low: 0, high: 138 },
    { name: 'Z2 · Aerobic', low: 138, high: 153 },
    { name: 'Z3 · Tempo', low: 153, high: 160 },
    { name: 'Z4 · Threshold', low: 160, high: 172 },
    { name: 'Z5 · VO₂max', low: 172, high: null as unknown as number },
  ],
  paceZones: [
    { name: 'Z1 · Recovery', low: 369, high: null as unknown as number },
    { name: 'Z2 · Aerobic', low: 326, high: 369 },
    { name: 'Z3 · Tempo', low: 303, high: 326 },
    { name: 'Z4 · Threshold', low: 283, high: 303 },
    { name: 'Z5 · VO₂max', low: 0, high: 283 },
  ],
  powerZones: [
    { name: 'Z1 · Active Recovery', low: 0, high: 130 },
    { name: 'Z2 · Endurance', low: 130, high: 178 },
    { name: 'Z3 · Tempo', low: 178, high: 213 },
    { name: 'Z4 · Threshold', low: 213, high: 249 },
    { name: 'Z5 · VO₂max', low: 249, high: null as unknown as number },
  ],
}

export function buildFixture(overrides: { notes?: ApiNote[]; wellnessUpTo?: string } = {}) {
  const swim = poolSwim(8, 2, 57, 15)
  const records: ActivityRecord[] = [
    {
      externalId: 'i100',
      activity: activity({
        externalId: 'i100', sport: 'run', date: '2026-10-19', title: 'Easy run', distanceM: 9300, movingTimeSec: 3600,
        avgHr: 127, maxHr: 138, paceSecondsPerKm: 387, trainingLoad: 55, efficiencyFactor: 1.2, elevationGainM: 20,
      }),
      fit: null,
      intervalSummary: ['8x 6m30s 127bpm', '1x 8m3s 126bpm'],
    },
    {
      externalId: 'i101',
      activity: activity({
        externalId: 'i101', sport: 'run', date: '2026-10-15', title: 'Thursday Tempo', distanceM: 12300, movingTimeSec: 4140,
        avgHr: 138, paceSecondsPerKm: 337, trainingLoad: 84, perceivedExertion: 4,
      }),
      fit: null,
      intervalSummary: ['4x 6m13s 130bpm', '6x 4m59s 141bpm'],
    },
    {
      externalId: 'i102',
      activity: activity({
        externalId: 'i102', sport: 'bike', date: '2026-10-21', title: 'Road ride', distanceM: 49800, movingTimeSec: 3600,
        avgHr: 120, avgPower: 160, weightedAvgPower: 168, intensity: 0.71, trainingLoad: 70, ftpAtTime: 237,
      }),
      fit: null,
      intervalSummary: null,
    },
    {
      externalId: 'i103',
      activity: activity({
        externalId: 'i103', sport: 'swim', date: '2026-10-20', title: 'Pool Swim', distanceM: 800, movingTimeSec: 1000,
        avgHr: 137, paceSecondsPerKm: 1140, swimPoolLengthM: 50, trainingLoad: 30,
      }),
      fit: swim.fit,
      intervalSummary: ['8x 100m 137bpm'],
    },
    {
      externalId: 'i104',
      activity: activity({
        externalId: 'i104', sport: 'run', date: '2026-09-30', title: 'Easy run', distanceM: 9100, movingTimeSec: 3500,
        avgHr: 137, paceSecondsPerKm: 384, trainingLoad: 60, efficiencyFactor: 1.1,
      }),
      fit: null,
      intervalSummary: ['9x 6m20s 137bpm'],
    },
    {
      externalId: 'i105',
      activity: activity({
        externalId: 'i105', sport: 'run', date: '2026-10-17', title: 'Stop-start run', distanceM: 8000, movingTimeSec: 2900,
        avgHr: 140, paceSecondsPerKm: 362, trainingLoad: 50,
      }),
      fit: null,
      intervalSummary: null,
    },
  ]

  // Steady run, HR drifts up 5% over the hour at constant speed.
  const steadyRun = streams({ seconds: 3600, speed: () => 2.6, hr: (t) => 125 + (t / 3600) * 6 })
  const tempoRun = streams({
    seconds: 4140,
    speed: (t) => (Math.floor(t / 300) % 2 ? 3.3 : 2.7),
    hr: (t) => (Math.floor(t / 300) % 2 ? 150 : 132),
  })
  const ride = streams({
    seconds: 3600,
    speed: () => 8,
    hr: (t) => 118 + (t / 3600) * 3,
    watts: (t) => (t > 600 && t < 1800 ? 215 : 150),
    altitudeKey: 'altitude',
    altitude: (t) => 300 + t / 20,
  })
  // Stopped for 12 of every 30 minutes... every 5 min, 40 s stop.
  const stopStart = streams({ seconds: 3300, speed: (t) => (t % 300 < 260 ? 2.8 : 0), hr: () => 140 })
  const streamMap: Record<string, unknown> = { i100: steadyRun, i101: tempoRun, i102: ride, i103: swim.streams, i105: stopStart }

  const wellness: WellnessDay[] = []
  const garmin: GarminDay[] = []
  const wellnessTo = overrides.wellnessUpTo ?? TODAY
  for (let i = 80; i >= 0; i--) {
    const date = addDays(TODAY, -i)
    if (date > wellnessTo) continue
    const recent = i < 7
    wellness.push({
      date,
      payload: {
        hrvRmssd: i % 5 === 0 ? null : recent ? 70 : 82 + (i % 3) * 3,
        restingHr: recent ? 53 : 49 + (i % 2),
        sleepDurationSec: (6.5 + (i % 3) * 0.5) * 3600,
        sleepScore: 75,
        fatigue: 2,
      },
    })
    garmin.push({
      date,
      restingHr: null,
      minHr: null,
      maxHr: null,
      sleep: { durationSec: 7 * 3600, deepSec: 3600, lightSec: null, remSec: null, awakeSec: null, score: 80, scoreQualifier: null, awakeCount: null, avgSleepStress: null, avgRespiration: null, avgHr: null, needMin: 480, needBaselineMin: 480, needFeedback: null },
      hrv: { lastNightAvg: 75, lastNight5MinHigh: null, weeklyAvg: 80, status: recent ? 'UNBALANCED' : 'BALANCED', baselineLow: 69, baselineHigh: 117 },
      bodyBattery: { min: 20, max: 90, charged: null, drained: null, end: null },
      stress: { avg: 25, max: null, qualifier: null, highPct: null, restPct: null },
      respiration: null,
      intensityMinutes: null,
      steps: null,
      weightKg: null,
    })
  }

  const fitness: FitnessPoint[] = []
  for (let i = 120; i >= 0; i--) {
    const date = addDays(TODAY, -i)
    fitness.push({ date, ctl: 80 + i * 0.02, atl: 70, tsb: 10 - i * 0.02, load: i % 7 === 0 ? 0 : 75, rampRate: -1, source: 'wellness', isProjection: false })
  }

  const plan: PlanWindow = {
    plan: { id: 9, name: 'Block B', startDate: '2026-10-19', endDate: '2026-12-27' },
    weeks: [{ weekNumber: 1, phase: 'build', focus: 'volume', targetMinutes: 600 }],
    sessions: [
      { id: 101, sessionKey: 'mon_run', weekNumber: 1, date: '2026-10-19', type: 'run', title: 'Easy run', durationMin: 60, description: null, workoutText: null, moved: false },
      { id: 102, sessionKey: 'sat_track', weekNumber: 1, date: '2026-10-24', type: 'run', title: 'Track 5x1 km', durationMin: 70, description: null, workoutText: '5x\n- 1km 4:40/km Pace', moved: true },
    ],
  }

  const notes: ApiNote[] = overrides.notes ?? [
    note(1, 'test_result', 'CSS test 2026-09-29: 1:53/100m', 'x'.repeat(900), '2026-09-29', null),
    note(2, 'agreed_plan', 'Week of 2026-10-19', 'Mon easy run\nSat track', '2026-10-19', '2026-10-25'),
    note(3, 'agreed_plan', 'Week of 2026-10-12', 'old week', '2026-10-12', '2026-10-18'),
    note(4, 'injury', 'Left knee niggle', 'Gate track sessions.', '2026-10-03', null),
  ]

  const calls: string[] = []
  const data: CoachData = {
    userId: 'u1',
    today: TODAY,
    async listActivities({ from, to, sport }) {
      return records
        .filter((r) => r.activity.date >= from && r.activity.date <= to && (!sport || r.activity.sport === sport))
        .sort((a, b) => a.activity.date.localeCompare(b.activity.date))
    },
    async getActivity(id) {
      return records.find((r) => r.externalId === id) ?? null
    },
    async getStreams(id, types) {
      calls.push(`streams:${id}`)
      const s = streamMap[id] as { type: string }[] | undefined
      if (!s) return null
      return types ? s.filter((x) => types.includes(x.type)) : s
    },
    async listWellness(from, to) {
      return wellness.filter((w) => w.date >= from && w.date <= to)
    },
    async listGarminDays(from, to) {
      return garmin.filter((g) => g.date >= from && g.date <= to)
    },
    async getMetrics() {
      return METRICS
    },
    async listThresholdHistory() {
      return [{ effectiveDate: '2026-10-15', source: 'intervals', payload: { runThresholdSecPerKm: 286, lthr: { run: 172 } } }]
    },
    async listPendingThresholdSuggestions() {
      return [{ metric: 'ftp', currentValue: 237, proposedValue: 250, confidence: 'medium', method: '20-min climb', createdAt: '2026-10-20' }]
    },
    async listTests() {
      return [{ testType: 'css', value: 113, unit: 's/100m', testedAt: '2026-09-29', notes: '400/100 test' }]
    },
    async getFitnessSeries(from, to) {
      return fitness.filter((p) => p.date >= from && p.date <= to)
    },
    async getPlanWindow(from, to) {
      return { ...plan, sessions: plan.sessions.filter((s) => s.date >= from && s.date <= to) }
    },
    async listRaces() {
      return [{ name: 'IRONMAN Vitoria-Gasteiz', distance: 'ironman', date: '2027-07-11', location: 'Spain', notes: null }]
    },
    async listNotes({ kinds, includeArchived }) {
      return notes.filter((n) => (!kinds || kinds.includes(n.kind)) && (includeArchived || n.status === 'active'))
    },
    async getDurability() {
      return new Map()
    },
    async getWorkoutSettings() {
      const sport = (raw: unknown) => sportSettingsFromIntervals(raw as Record<string, unknown>, intervalsAthlete.icu_resting_hr)
      const counts = { power: 7, hr: 7, pace: 7 }
      return {
        settings: { bike: sport(intervalsAthlete.ride), run: sport(intervalsAthlete.run), swim: sport(intervalsAthlete.swim) },
        zoneCounts: { bike: counts, run: counts, swim: counts },
        source: 'cached' as const,
        fetchedAt: null,
      }
    },
    async getPlanSlice() {
      return null
    },
    async getLaps() {
      return []
    },
    async listFeedback() {
      return new Map()
    },
  }
  return { data, ctx: { data }, records, calls }
}

export function note(
  id: number,
  kind: ApiNote['kind'],
  title: string,
  body: string,
  effectiveDate: string | null,
  expiresAt: string | null,
  status: ApiNote['status'] = 'active',
): ApiNote {
  return {
    id,
    kind,
    title,
    body,
    effectiveDate,
    expiresAt,
    source: 'import',
    status,
    expired: expiresAt !== null && expiresAt < TODAY,
    createdAt: '2026-10-20T10:00:00.000Z',
    updatedAt: '2026-10-20T10:00:00.000Z',
  }
}
