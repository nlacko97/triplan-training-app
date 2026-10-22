import type { AthleteMetricsInput } from '~~/shared/schemas/metrics'
import {
  DAY_TO_ISO,
  type DayName,
  type PlanGenerationInput,
  type PlanSessionAi,
} from '~~/shared/schemas/plan'

/**
 * Week-1 diagnostic test sessions. When the athlete hasn't recorded a
 * threshold metric, the first week of the plan includes a structured test for
 * that discipline so we can calibrate zones before the build phase ramps up.
 *
 * Each discipline is gated independently — a swimmer who knows their CSS but
 * not their FTP gets a bike test only.
 *
 * Test placement:
 *   - Bike FTP test → preferred long-ride day (legs already cleared for it).
 *   - Run threshold test → preferred long-run day.
 *   - Swim CSS test → first available swim-capable day that isn't already
 *     hosting a test or rest. Falls back to the next available training day
 *     if every preferred slot collides.
 */

export type MissingMetrics = {
  ftp: boolean
  threshold: boolean
  css: boolean
}

export function detectMissingMetrics(metrics: AthleteMetricsInput): MissingMetrics {
  return {
    ftp: !metrics.ftpWatts || metrics.ftpWatts <= 0,
    // `thresholdPacePerKmSeconds` is the only run input that drives pace zone
    // derivation (see `derivePaceZones`); 5K/10K times are informational only.
    threshold: !metrics.thresholdPacePerKmSeconds || metrics.thresholdPacePerKmSeconds <= 0,
    css: !metrics.cssSecondsPer100m || metrics.cssSecondsPer100m <= 0,
  }
}

export function hasAnyMissingMetrics(missing: MissingMetrics): boolean {
  return missing.ftp || missing.threshold || missing.css
}

/**
 * Build the diagnostic test sessions. Returns an empty array when the athlete
 * has every threshold recorded; otherwise emits one structured session per
 * missing metric, with a non-overlapping day for each.
 *
 * `weekNumber` is supplied by the caller — it is the first base/build week of
 * the plan, NOT necessarily week 1. Tests are hard, all-out efforts, so they
 * must never land in a recovery / race / taper week (e.g. when the athlete is
 * opening the plan in recovery after a recent race).
 */
export function buildDiagnosticTests(args: {
  missing: MissingMetrics
  input: PlanGenerationInput
  weekNumber: number
}): PlanSessionAi[] {
  const { missing, input, weekNumber } = args
  if (!hasAnyMissingMetrics(missing)) return []

  const trainingDays = new Set<number>(input.availableDays.map((d) => DAY_TO_ISO[d]))
  const restDay = DAY_TO_ISO[input.preferredRestDay]
  trainingDays.delete(restDay)

  const used = new Set<number>()
  const sessions: PlanSessionAi[] = []

  if (missing.ftp) {
    const day = pickDay(trainingDays, used, input.preferredLongRideDay)
    if (day !== null) {
      used.add(day)
      sessions.push(bikeFtpTest(weekNumber, day))
    }
  }

  if (missing.threshold) {
    const day = pickDay(trainingDays, used, input.preferredLongRunDay)
    if (day !== null) {
      used.add(day)
      sessions.push(runThresholdTest(weekNumber, day))
    }
  }

  if (missing.css) {
    const day = pickDay(trainingDays, used, null)
    if (day !== null) {
      used.add(day)
      sessions.push(swimCssTest(weekNumber, day))
    }
  }

  return sessions
}

function pickDay(
  available: Set<number>,
  used: Set<number>,
  preferred: DayName | null,
): number | null {
  if (preferred) {
    const p = DAY_TO_ISO[preferred]
    if (available.has(p) && !used.has(p)) return p
  }
  // Walk Mon→Sun, pick the first free training day.
  for (let d = 1; d <= 7; d++) {
    if (available.has(d) && !used.has(d)) return d
  }
  return null
}

/* ───────────────────────── Test session templates ───────────────────────── */

function bikeFtpTest(weekNumber: number, dayOfWeek: number): PlanSessionAi {
  return {
    weekNumber,
    dayOfWeek,
    sessionKey: 'diag_bike_ftp_test',
    type: 'test',
    title: 'FTP test (20-min)',
    description:
      'Diagnostic ride to set bike training zones. Push the 20-min effort as hard as you can hold evenly — FTP = 95% of average power.',
    durationMin: 60,
    target: {
      zone: 'Test',
      rpe: 9,
      notes: 'Fuel and hydrate normally. Record average power for the 20-min block.',
      structure: {
        blocks: [
          {
            kind: 'warmup',
            label: 'Easy spin → Z2',
            durationMin: 15,
            target: { zone: 'Z1-Z2', rpe: 3, notes: 'Build gradually to aerobic effort.' },
          },
          {
            kind: 'set',
            label: '3 × 1-min openers',
            durationMin: 6,
            target: { zone: 'Z4', rpe: 7 },
            reps: {
              count: 3,
              steps: [
                { label: '1-min hard', durationMin: 1, target: { zone: 'Z4', rpe: 7 } },
                { label: '1-min easy', durationMin: 1, target: { zone: 'Z1', rpe: 2 } },
              ],
            },
          },
          {
            kind: 'main',
            label: '20-min FTP test',
            durationMin: 20,
            target: {
              zone: 'Z4',
              rpe: 9,
              notes: 'Hold the highest power you can sustain evenly for the full 20 minutes.',
            },
          },
          {
            kind: 'cooldown',
            label: 'Easy spin',
            durationMin: 19,
            target: { zone: 'Z1', rpe: 2 },
          },
        ],
      },
    },
  }
}

function runThresholdTest(weekNumber: number, dayOfWeek: number): PlanSessionAi {
  return {
    weekNumber,
    dayOfWeek,
    sessionKey: 'diag_run_threshold_test',
    type: 'test',
    title: 'Run threshold test (5K time trial)',
    description:
      'All-out 5K time trial after a thorough warm-up. Threshold pace ≈ 5K pace + 10-15 s/km. Pick a flat course or treadmill.',
    durationMin: 50,
    target: {
      zone: 'Test',
      rpe: 9,
      notes: 'Even pacing — split the 5K into 1K chunks rather than going out hot.',
      structure: {
        blocks: [
          {
            kind: 'warmup',
            label: 'Easy + strides',
            durationMin: 15,
            target: { zone: 'Z1-Z2', rpe: 3, notes: 'Finish with 4 × 20-second strides.' },
          },
          {
            kind: 'main',
            label: '5K time trial',
            durationMin: 25,
            target: {
              zone: 'Z4-Z5',
              rpe: 9,
              notes: 'Hold the fastest pace you can carry through the full 5K. Record total time.',
            },
          },
          {
            kind: 'cooldown',
            label: 'Easy jog',
            durationMin: 10,
            target: { zone: 'Z1', rpe: 2 },
          },
        ],
      },
    },
  }
}

function swimCssTest(weekNumber: number, dayOfWeek: number): PlanSessionAi {
  return {
    weekNumber,
    dayOfWeek,
    sessionKey: 'diag_swim_css_test',
    type: 'test',
    title: 'Swim CSS test (400 + 200)',
    description:
      'Critical Swim Speed test. CSS pace per 100m = (400 m time − 200 m time) / 2. Use a pool clock and full recovery between TTs.',
    durationMin: 50,
    target: {
      zone: 'Test',
      rpe: 9,
      notes: 'Warm up well — these are flat-out efforts.',
      structure: {
        blocks: [
          {
            kind: 'warmup',
            label: 'Easy + drills + build',
            durationMin: 15,
            target: { zone: 'Z1-Z2', rpe: 3, notes: '300 easy, 4 × 50 drills, 4 × 50 build.' },
          },
          {
            kind: 'main',
            label: '400 m TT',
            durationMin: 8,
            target: {
              zone: 'Z4-Z5',
              rpe: 9,
              notes: 'All-out 400 — pace evenly, finish strong. Record time.',
            },
          },
          {
            kind: 'rest',
            label: 'Easy recovery',
            durationMin: 5,
            target: { zone: 'Z1', rpe: 1, notes: 'Slow swim or hang at the wall.' },
          },
          {
            kind: 'main',
            label: '200 m TT',
            durationMin: 4,
            target: {
              zone: 'Z4-Z5',
              rpe: 9,
              notes: 'All-out 200 — record time.',
            },
          },
          {
            kind: 'cooldown',
            label: 'Easy swim',
            durationMin: 18,
            target: { zone: 'Z1', rpe: 2 },
          },
        ],
      },
    },
  }
}
