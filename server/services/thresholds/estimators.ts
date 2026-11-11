import type { ThresholdSource } from './source'
import {
  REP_TO_THRESHOLD,
  bestRepGroup,
  bestRollingMean,
  cssFromPair,
  fitCriticalSpeed,
  fmtPace,
  ftpFromCurve,
  median,
  pickEffort,
  weightedMedian,
  type Confidence,
} from './math'
import type { StoredMetrics, ThresholdEstimate, WorkoutLite } from './types'

/**
 * Per-metric estimators. Each returns null when there is no usable evidence,
 * and never throws on a source failure (it just contributes nothing), so one
 * broken endpoint can't hide the other estimates. Curves, laps and streams
 * come from intervals.icu or the athlete's Garmin files (./source.ts).
 */

export type EstimatorInput = {
  source: ThresholdSource | null
  workouts: WorkoutLite[]
  stored: StoredMetrics
  /** YYYY-MM-DD "today" used for recency maths. */
  today: string
  /**
   * Max HR from outside the app's metrics (profile, Garmin's own HR zone setup)
   * for athletes whose metrics aren't set yet, e.g. a new Garmin user whose
   * import runs detection before onboarding asks for max HR.
   */
  maxHrHint?: number | null
}

/**
 * Max HR to gate "hard" sessions with: stored, else the hint, else the
 * second-highest session max HR of the lookback (one spike can't set it).
 */
export function lthrGateMaxHr(input: Pick<EstimatorInput, 'stored' | 'workouts' | 'maxHrHint'>): number | null {
  const { stored, workouts, maxHrHint } = input
  const fromStored = stored.maxHr ?? (stored.hrZone4Bpm ? Math.round(stored.hrZone4Bpm / 0.92) : null)
  if (fromStored) return fromStored
  if (maxHrHint) return maxHrHint
  const seen = workouts
    .filter((w) => (w.sportType === 'run' || w.sportType === 'bike') && w.maxHr && w.maxHr >= 120 && w.maxHr <= 220)
    .map((w) => w.maxHr!)
    .sort((a, b) => b - a)
  return seen.length >= 2 ? seen[1]! : null
}

const DAY_MS = 86_400_000

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(b) - Date.parse(a)) / DAY_MS)
}

function downgrade(c: Confidence): Confidence {
  return c === 'high' ? 'medium' : 'low'
}

function byId(workouts: WorkoutLite[]): Map<string, WorkoutLite> {
  return new Map(workouts.map((w) => [w.externalId, w]))
}

async function safe<T>(fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn()
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// Bike FTP
// ---------------------------------------------------------------------------

export async function estimateFtp(input: EstimatorInput): Promise<ThresholdEstimate | null> {
  const { source, workouts, today } = input
  const index = byId(workouts)
  const flags: string[] = []
  const activities: ThresholdEstimate['evidence']['activities'] = []
  const efforts: ThresholdEstimate['evidence']['efforts'] = []

  // (a) intervals.icu's rolling power-model eFTP, last 6 weeks. Outdoor
  // power-meter rides count double: trainers (esp. smart-trainer power) read low.
  const rides = workouts.filter(
    (w) =>
      w.sportType === 'bike' &&
      w.estimatedFtp &&
      w.estimatedFtp > 0 &&
      w.workoutDate &&
      daysBetween(w.workoutDate, today) <= 42,
  )
  let efftp: number | null = null
  if (rides.length >= 2) {
    efftp = weightedMedian(rides.map((w) => ({ value: w.estimatedFtp!, weight: w.isTrainer ? 1 : 2 })))
    const newest = [...rides].sort((a, b) => (b.workoutDate ?? '').localeCompare(a.workoutDate ?? ''))[0]!
    efforts.push({ label: `Median eFTP, ${rides.length} rides / 6 wk`, value: `${Math.round(efftp!)} W` })
    activities.push({ externalId: newest.externalId, date: newest.workoutDate, label: `eFTP ${Math.round(newest.estimatedFtp!)} W` })
  }

  // (b) best 20 min × 0.95 / best 8 min × 0.90 from the 6-week power curve.
  let curve: ReturnType<typeof ftpFromCurve> = null
  let curveTrainerOnly = false
  if (source) {
    const pc = await safe(() => source.powerCurve(42))
    if (!pc) flags.push(`Power curve unavailable${source.kind === 'intervals' ? ' from intervals.icu' : ''}; estimate uses eFTP only.`)
    if (pc) {
      const at = (s: number) => {
        const i = pc.secs.indexOf(s)
        return i >= 0 && Number.isFinite(pc.values[i]!) ? { w: pc.values[i]!, id: pc.activityIds[i] ?? null } : null
      }
      const p20 = at(1200)
      const p8 = at(480)
      curve = ftpFromCurve(p20?.w ?? null, p8?.w ?? null)
      if (curve) {
        const src = curve.basis === '20min' ? p20 : p8
        efforts.push(
          ...(p20 ? [{ label: 'Best 20 min (6 wk)', value: `${Math.round(p20.w)} W → ×0.95 = ${Math.round(p20.w * 0.95)} W` }] : []),
          ...(p8 ? [{ label: 'Best 8 min (6 wk)', value: `${Math.round(p8.w)} W → ×0.90 = ${Math.round(p8.w * 0.9)} W` }] : []),
        )
        for (const [p, label] of [[p20, 'best 20 min'], [p8, 'best 8 min']] as const) {
          if (p?.id) {
            const w = index.get(p.id)
            activities.push({ externalId: p.id, date: w?.workoutDate ?? null, label: `${label} ${Math.round(p.w)} W${w?.isTrainer ? ' (trainer)' : ''}` })
          }
        }
        const sw = src?.id ? index.get(src.id) : undefined
        curveTrainerOnly = !!sw?.isTrainer
      }
    }
  }

  if (efftp === null && !curve) return null

  const candidates = [efftp, curve?.value ?? null].filter((v): v is number => v !== null)
  const value = Math.round(Math.max(...candidates))

  // Trainer-only evidence: every contributing ride was indoors.
  const trainerOnly = rides.length > 0 ? rides.every((w) => w.isTrainer) && (curve === null || curveTrainerOnly) : curveTrainerOnly
  if (trainerOnly) flags.push('Trainer-only evidence: trainer power typically reads ~5-10% below a power meter, so true FTP may be higher.')

  let confidence: Confidence
  if (efftp !== null && curve) {
    confidence = Math.abs(efftp - curve.value) / Math.max(efftp, curve.value) <= 0.05 ? 'high' : 'medium'
  } else {
    confidence = 'medium'
  }
  if (curve?.basis === '8min' && (efftp === null || curve.value > efftp * 1.03)) {
    confidence = confidence === 'high' ? 'medium' : confidence
    flags.push('Driven by the 8-minute effort (x0.90), which overstates FTP for athletes with a low aerobic base.')
  }
  if (trainerOnly) confidence = downgrade(confidence)
  if (source && !curve) confidence = 'low'

  const basis = value === Math.round(efftp ?? -1) ? 'power-model eFTP' : curve?.basis === '20min' ? 'best 20 min x 0.95' : 'best 8 min x 0.90'
  return {
    metric: 'ftp',
    value,
    confidence,
    evidence: {
      method: 'max(median eFTP over 6 weeks, best 20 min x 0.95, best 8 min x 0.90)',
      summary: `${value} W from ${basis}; hard efforts in training are usually submaximal, so FTP is at least this.`,
      lowerBound: true,
      flags,
      activities,
      efforts,
    },
  }
}

// ---------------------------------------------------------------------------
// Run: critical speed -> threshold pace
// ---------------------------------------------------------------------------

export async function estimateRunThreshold(input: EstimatorInput): Promise<ThresholdEstimate | null> {
  const { source, workouts, today } = input
  if (!source) return null
  const pc = await safe(() => source.paceCurve('Run', 60))
  if (!pc) return null
  const short = pickEffort(pc.distanceM, pc.timeSec, 210, 120, 330)
  const long = pickEffort(pc.distanceM, pc.timeSec, 720, 540, 1080)
  if (!short || !long) return null
  const fit = fitCriticalSpeed(short, long)
  if (!fit) return null

  const index = byId(workouts)
  const flags: string[] = []
  const acts: ThresholdEstimate['evidence']['activities'] = []
  let oldest = 0
  for (const [e, label] of [[short, 'short'], [long, 'long']] as const) {
    const id = pc.activityIds[e.index]
    const w = id ? index.get(id) : undefined
    if (id) acts.push({ externalId: id, date: w?.workoutDate ?? null, label: `${label} effort ${Math.round(e.distanceM)} m in ${fmtDur(e.timeSec)} (${fmtPace(e.timeSec / e.distanceM * 1000)}/km)` })
    if (w?.workoutDate) oldest = Math.max(oldest, daysBetween(w.workoutDate, today))
  }

  let confidence: Confidence = 'medium'
  if (fit.dPrimeM >= 60 && fit.dPrimeM <= 350 && oldest <= 28) confidence = 'high'
  if (fit.dPrimeM < 60) flags.push(`D' is only ${Math.round(fit.dPrimeM)} m: one of the two efforts was probably submaximal, treat as a lower bound.`)
  if (fit.dPrimeM > 400) {
    confidence = 'low'
    flags.push(`D' of ${Math.round(fit.dPrimeM)} m is implausibly large: the short effort is out of line with the long one.`)
  }
  if (oldest > 42) flags.push('Efforts are more than 6 weeks old.')

  let value = Math.round(fit.csPaceSecPerKm)
  let method = "2-parameter critical speed (distance = CS x t + D'); threshold pace taken as CS"
  let summary = `CS ${fmtPace(fit.csPaceSecPerKm)}/km, D' ${Math.round(fit.dPrimeM)} m from ${Math.round(short.distanceM)} m and ${Math.round(long.distanceM)} m best efforts (60 days). CS sits close to 30-40 min race pace, so it is used as threshold pace; submaximal efforts make it a lower bound.`
  const efforts = [
    { label: `Best ${Math.round(short.distanceM)} m`, value: fmtDur(short.timeSec) },
    { label: `Best ${Math.round(long.distanceM)} m`, value: fmtDur(long.timeSec) },
    { label: "D'", value: `${Math.round(fit.dPrimeM)} m` },
  ]

  // Cross-check: repeated 1-2 km reps (e.g. 3 x 1k) in the last 4 weeks. A best-effort
  // curve can't see these (rest between reps), yet they show what pace is sustainable.
  const runs = workouts
    .filter((w) => w.sportType === 'run' && w.workoutDate && daysBetween(w.workoutDate, today) <= 28 && (w.durationSec ?? 0) >= 1500)
    .sort((a, b) => (b.workoutDate ?? '').localeCompare(a.workoutDate ?? ''))
    .slice(0, 8)
  let repHit: { w: WorkoutLite; pace: number; count: number } | null = null
  for (const w of runs) {
    const iv = await safe(() => source.intervals(w.externalId))
    if (!iv) continue
    const g = bestRepGroup(
      iv.filter((i) => (i.type ?? 'WORK') === 'WORK').map((i) => ({ distance: i.distance ?? 0, timeSec: i.moving_time ?? 0 })),
    )
    if (g && (!repHit || g.paceSecPerKm < repHit.pace)) repHit = { w, pace: g.paceSecPerKm, count: g.count }
  }
  if (repHit) {
    const repThreshold = repHit.pace * REP_TO_THRESHOLD
    acts.push({ externalId: repHit.w.externalId, date: repHit.w.workoutDate, label: `${repHit.count} x 1-2 km reps @ ${fmtPace(repHit.pace)}/km` })
    efforts.push({ label: `${repHit.count} reps avg`, value: `${fmtPace(repHit.pace)}/km` })
    if (repThreshold < fit.csPaceSecPerKm - 5) {
      value = Math.round(repThreshold)
      method = `Repeated-rep pace x ${REP_TO_THRESHOLD} (faster than the critical-speed fit)`
      summary = `${repHit.count} reps of 1-2 km at ${fmtPace(repHit.pace)}/km imply threshold near ${fmtPace(repThreshold)}/km; the critical-speed fit (${fmtPace(fit.csPaceSecPerKm)}/km) is slower because best-effort curves miss rep sessions. Lower bound.`
      flags.push(`Critical-speed fit alone gives ${fmtPace(fit.csPaceSecPerKm)}/km; rep session used instead.`)
      if (confidence === 'high') confidence = 'medium'
    } else {
      flags.push(`Rep session (${repHit.count} reps @ ${fmtPace(repHit.pace)}/km) is consistent with the critical-speed fit.`)
    }
  }

  return {
    metric: 'run_threshold_pace',
    value,
    confidence,
    evidence: { method, summary, lowerBound: true, flags, activities: acts, efforts },
  }
}

function fmtDur(sec: number): string {
  const s = Math.round(sec)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// ---------------------------------------------------------------------------
// Swim CSS
// ---------------------------------------------------------------------------

const CSS_TITLE = /\bcss\b|\bt[ -]?30\b|\b(200|400)\b|time ?trial|\btest\b/i
const MAX_SWIM_SESSIONS = 20

export async function estimateCss(input: EstimatorInput): Promise<ThresholdEstimate | null> {
  const { source, workouts, today } = input
  if (!source) return null
  // Pool swims only (open-water laps are GPS noise), last 60 days, newest first.
  const swims = workouts
    .filter((w) => w.sportType === 'swim' && w.poolLength && w.workoutDate && daysBetween(w.workoutDate, today) <= 60)
    .sort((a, b) => (b.workoutDate ?? '').localeCompare(a.workoutDate ?? ''))
    .slice(0, MAX_SWIM_SESSIONS)

  type Pair = { w: WorkoutLite; t200: number; t400: number; css: number; titled: boolean }
  const pairs: Pair[] = []
  for (const w of swims) {
    const intervals = await safe(() => source.intervals(w.externalId))
    if (!intervals) continue
    const work = intervals.filter((i) => (i.type ?? 'WORK') === 'WORK')
    const t = (lo: number, hi: number) =>
      Math.min(
        ...work
          .filter((i) => (i.distance ?? 0) >= lo && (i.distance ?? 0) <= hi && (i.moving_time ?? 0) > 0)
          .map((i) => i.moving_time!),
      )
    const t200 = t(195, 205)
    const t400 = t(395, 405)
    if (!Number.isFinite(t200) || !Number.isFinite(t400)) continue
    const css = cssFromPair(t200, t400)
    if (css === null || css < 70 || css > 180) continue
    pairs.push({ w, t200, t400, css, titled: CSS_TITLE.test(w.title) && !/^pool swim$/i.test(w.title) })
  }
  if (!pairs.length) return null

  const titled = pairs.filter((p) => p.titled)
  const used = titled.length ? titled : pairs
  const value = Math.round(median(used.map((p) => p.css))!)
  const flags: string[] = []
  let confidence: Confidence = titled.length ? 'high' : used.length >= 3 ? 'medium' : 'low'
  if (!titled.length) flags.push('Inferred from regular sets (fastest 200 and 400 in the same session), not an explicit CSS test.')
  const spread = Math.max(...used.map((p) => p.css)) - Math.min(...used.map((p) => p.css))
  if (used.length > 1 && spread > 8) {
    confidence = downgrade(confidence)
    flags.push(`Sessions disagree by ${Math.round(spread)} s/100m.`)
  }
  return {
    metric: 'css',
    value,
    confidence,
    evidence: {
      method: 'CSS = (400 m - 200 m) / (t400 - t200) from pool intervals in the same session; median across sessions',
      summary: `${fmtDur(value)}/100m from ${used.length} session${used.length === 1 ? '' : 's'} (${titled.length ? 'titled as a test' : 'inferred'}). Training 200s/400s are rarely maximal, so true CSS is at least this fast.`,
      lowerBound: true,
      flags,
      activities: used.slice(0, 4).map((p) => ({
        externalId: p.w.externalId,
        date: p.w.workoutDate,
        label: `200 in ${fmtDur(p.t200)}, 400 in ${fmtDur(p.t400)} -> ${fmtDur(p.css)}/100m`,
      })),
      efforts: used.slice(0, 4).map((p) => ({ label: p.w.workoutDate ?? '', value: `${fmtDur(p.t200)} / ${fmtDur(p.t400)}` })),
    },
  }
}

// ---------------------------------------------------------------------------
// LTHR
// ---------------------------------------------------------------------------

const LTHR_WINDOW_S = 20 * 60
const LTHR_LAST_S = 10 * 60
const MAX_LTHR_SESSIONS = 6

export async function estimateLthr(input: EstimatorInput): Promise<ThresholdEstimate | null> {
  const { source, workouts, today } = input
  if (!source) return null
  const maxHrRef = lthrGateMaxHr(input)
  const gate = maxHrRef ? maxHrRef * 0.85 : 0

  // Hardest-looking long-ish sessions of the last 8 weeks, run and bike.
  const cands = workouts
    .filter(
      (w) =>
        (w.sportType === 'run' || w.sportType === 'bike') &&
        !w.isRace &&
        w.avgHr &&
        w.durationSec &&
        w.durationSec >= 1500 &&
        w.workoutDate &&
        daysBetween(w.workoutDate, today) <= 56,
    )
    .sort((a, b) => (b.avgHr ?? 0) - (a.avgHr ?? 0))
    .slice(0, MAX_LTHR_SESSIONS)

  type Hit = { w: WorkoutLite; windowMean: number; lastMean: number }
  const hits: Hit[] = []
  for (const w of cands) {
    const s = await safe(() => source.hrStreams(w.externalId))
    if (!s) continue
    // Resample to 1 Hz so "20 minutes" means 20 minutes regardless of device rate.
    const hr1 = resampleHr(s.time, s.heartrate)
    const best = bestRollingMean(hr1, LTHR_WINDOW_S)
    if (!best || best.mean < gate) continue
    const last = hr1.slice(best.start + LTHR_WINDOW_S - LTHR_LAST_S, best.start + LTHR_WINDOW_S)
    hits.push({ w, windowMean: best.mean, lastMean: last.reduce((a, b) => a + b, 0) / last.length })
  }
  if (!hits.length) return null

  const value = Math.round(median(hits.map((h) => h.lastMean))!)
  const flags: string[] = []
  const confidence: Confidence = hits.length >= 3 ? 'medium' : 'low'
  if (hits.length === 1) flags.push('Single session of evidence.')
  const spread = Math.max(...hits.map((h) => h.lastMean)) - Math.min(...hits.map((h) => h.lastMean))
  if (spread > 8) flags.push(`Sessions span ${Math.round(spread)} bpm; sports differ in achievable HR.`)
  return {
    metric: 'lthr',
    value,
    confidence,
    evidence: {
      method: 'Mean HR over the last 10 min of the hardest sustained 20 min window, median across the hardest sessions (races excluded)',
      summary: `${value} bpm from ${hits.length} sustained hard effort${hits.length === 1 ? '' : 's'}; a submaximal effort under-reads LTHR, so this is a lower bound.`,
      lowerBound: true,
      flags,
      activities: hits.map((h) => ({
        externalId: h.w.externalId,
        date: h.w.workoutDate,
        label: `${h.w.sportType}: 20 min avg ${Math.round(h.windowMean)}, last 10 min ${Math.round(h.lastMean)} bpm`,
      })),
      efforts: hits.map((h) => ({ label: `${h.w.workoutDate} ${h.w.sportType}`, value: `${Math.round(h.lastMean)} bpm` })),
    },
  }
}

/** Resample (time, hr) to one sample per second; spikes / zeros become NaN. */
export function resampleHr(time: number[], hr: number[]): number[] {
  if (!time.length) return []
  const n = Math.floor(time[time.length - 1]! - time[0]!) + 1
  if (!(n > 0) || n > 6 * 3600) return []
  const out: number[] = new Array(n).fill(NaN)
  const t0 = time[0]!
  for (let i = 0; i < time.length; i++) {
    const v = hr[i]!
    if (!Number.isFinite(v) || v < 40 || v > 215) continue
    out[Math.floor(time[i]! - t0)] = v
  }
  // Fill gaps up to 5 s by carrying the last value (pauses/auto-pause stay NaN).
  let last = NaN
  let gap = 0
  for (let i = 0; i < n; i++) {
    if (Number.isFinite(out[i]!)) {
      last = out[i]!
      gap = 0
    } else if (Number.isFinite(last) && ++gap <= 5) out[i] = last
  }
  return out
}
