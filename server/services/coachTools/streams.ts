/**
 * Stream analysis for `get_activity_detail`: a pure port of the
 * analyze-training skill's get-streams.mjs, keeping the rules that were
 * learned the hard way:
 *
 *  - Decoupling carries a `reliable` flag and the reasons it is not. It is
 *    only meaningful for a continuous, steady effort: structured / interval /
 *    drill sessions, stop-heavy sessions (≥ 10 % stopped), short sessions,
 *    HR drop-outs and hilly runs (speed:HR is confounded by terrain) all read
 *    as big "fades" that aren't. A drills-and-rest swim once read 16 %.
 *  - Elevation prefers intervals' corrected `fixed_altitude`. The raw
 *    barometric channel invents gradients (a flat track became a "1.6 %
 *    climb"), so a warning is attached and nothing should be grade-adjusted
 *    off it. When stream gain ≫ altitude range the course is flat and the
 *    gain figure is altimeter noise.
 *  - Bike steadiness on hills is VI (NP / avg), never sample-level power CV.
 *  - No HR for swims: wrist HR in water is unreliable.
 *  - Paces are moving-time based (replay/analysis.ts splits).
 */
import { computeSplits, movingSeconds, MOVING_MIN_MPS, MOVING_MIN_MPS_SWIM } from '../replay/analysis'
import type { ZoneBand } from '~~/shared/schemas/zones'
import type { MetricsPayload } from './types'
import { clock, isNum, pacePer100, pacePerKm, round } from './format'

export type StreamFields = {
  time: number[]
  hr: number[] | null
  watts: number[] | null
  cadence: number[] | null
  velocity: number[] | null
  distance: number[] | null
  altitude: number[] | null
  altitudeSource: 'fixed_altitude' | 'altitude' | null
}

function fieldsOf(raw: unknown): Record<string, unknown> {
  if (Array.isArray(raw)) {
    const out: Record<string, unknown> = {}
    for (const s of raw) {
      if (s && typeof s === 'object' && typeof (s as { type?: unknown }).type === 'string') {
        const d = (s as { data?: unknown }).data
        if (Array.isArray(d)) out[(s as { type: string }).type] = d
      }
    }
    return out
  }
  if (raw && typeof raw === 'object') {
    const r = raw as Record<string, unknown>
    for (const k of ['data', 'streams', 'activity_streams']) {
      if (r[k] && typeof r[k] === 'object') return fieldsOf(r[k])
    }
    return r
  }
  return {}
}

function nums(v: unknown): number[] | null {
  if (!Array.isArray(v) || v.length < 5) return null
  return v.map((x) => (isNum(x) ? x : 0))
}

/** Altitude must be forward-filled, not zero-filled: a null → 0 becomes a cliff. */
function alts(v: unknown): number[] | null {
  if (!Array.isArray(v) || v.length < 5) return null
  const first = v.find(isNum)
  if (first === undefined) return null
  let last = first as number
  return v.map((x) => (isNum(x) ? (last = x) : last))
}

export function extractStreams(raw: unknown): StreamFields | null {
  const src = fieldsOf(raw)
  const fixed = alts(src.fixed_altitude)
  const baro = fixed ? null : alts(src.altitude ?? src.elevation)
  const f = {
    hr: nums(src.heartrate ?? src.hr),
    watts: nums(src.watts ?? src.power),
    cadence: nums(src.cadence),
    velocity: nums(src.velocity_smooth ?? src.velocity),
    distance: nums(src.distance),
    altitude: fixed ?? baro,
    altitudeSource: fixed ? ('fixed_altitude' as const) : baro ? ('altitude' as const) : null,
  }
  const n = Math.max(f.hr?.length ?? 0, f.watts?.length ?? 0, f.velocity?.length ?? 0, f.distance?.length ?? 0)
  if (n < 5) return null
  const time = nums(src.time) ?? Array.from({ length: n }, (_, i) => i)
  return { time, ...f }
}

export type StreamSummaryOptions = {
  sport: string
  metrics: MetricsPayload
  /** The session has an interval structure (interval_summary "5x …", title "tempo"…). */
  structured: boolean
  isTrainer: boolean
  /** Distance-normalised gain from the device (m), for the hilly-run check. */
  deviceGainM?: number | null
  powerCurve?: boolean
}

type Decoupling = {
  metric: 'pw:hr' | 'speed:hr'
  pct: number | null
  firstHalfEf: number | null
  secondHalfEf: number | null
  reliable: boolean
  why?: string[]
  note: string
}

const HARD_STOP_PCT = 10
const MIN_STEADY_SEC = 20 * 60
const WARMUP_SKIP_SEC = 10 * 60

function zoneTime(values: number[], weights: number[], bands: ZoneBand[] | null | undefined, toMetric: (v: number) => number, gate: (v: number) => boolean) {
  if (!bands?.length) return null
  const secs = bands.map(() => 0)
  let total = 0
  for (let i = 0; i < values.length; i++) {
    const w = weights[i]!
    const raw = values[i]!
    if (w <= 0 || !gate(raw)) continue
    const v = toMetric(raw)
    let idx = bands.findIndex((b) => v >= b.low && (b.high == null || v < b.high))
    if (idx < 0) idx = v < bands[0]!.low ? 0 : bands.length - 1
    secs[idx]! += w
    total += w
  }
  if (total < 60) return null
  return bands
    .map((b, i) => ({ z: b.name.split(' ')[0]!, min: Math.round(secs[i]! / 60), pct: Math.round((secs[i]! / total) * 100) }))
    .filter((z) => z.pct > 0 || z.min > 0)
}

function bestMean(time: number[], values: number[], windowSec: number): number | null {
  let best = 0
  let lo = 0
  let sum = 0
  for (let hi = 0; hi < values.length; hi++) {
    sum += values[hi]!
    while (time[hi]! - time[lo]! > windowSec) {
      sum -= values[lo]!
      lo++
    }
    if (time[hi]! - time[lo]! >= windowSec * 0.9) {
      const a = sum / (hi - lo + 1)
      if (a > best) best = a
    }
  }
  return best > 0 ? Math.round(best) : null
}

/** Coefficient of variation of moving-weighted block means (blocks of `blockSec`). */
function blockCv(time: number[], values: number[], moving: number[], blockSec: number): number | null {
  const means: number[] = []
  let acc = 0
  let w = 0
  let t0 = time[0]!
  for (let i = 0; i < values.length; i++) {
    if (moving[i]! > 0) {
      acc += values[i]! * moving[i]!
      w += moving[i]!
    }
    if (time[i]! - t0 >= blockSec) {
      if (w >= blockSec * 0.8) means.push(acc / w)
      acc = 0
      w = 0
      t0 = time[i]!
    }
  }
  if (means.length < 6) return null
  const m = means.reduce((a, b) => a + b, 0) / means.length
  const sd = Math.sqrt(means.reduce((a, b) => a + (b - m) ** 2, 0) / (means.length - 1))
  return m > 0 ? sd / m : null
}

function normalizedPower(time: number[], watts: number[]): number | null {
  const rate = time.length > 1 ? (time[time.length - 1]! - time[0]!) / (time.length - 1) : 1
  const win = Math.max(1, Math.round(30 / (rate || 1)))
  if (watts.length < win) return null
  let sum = 0
  let acc = 0
  let n = 0
  for (let i = 0; i < watts.length; i++) {
    sum += watts[i]!
    if (i >= win) sum -= watts[i - win]!
    if (i >= win - 1) {
      acc += (sum / win) ** 4
      n++
    }
  }
  return n ? (acc / n) ** 0.25 : null
}

function elevation(f: StreamFields, opts: StreamSummaryOptions, distM: number) {
  if (!f.altitude || opts.isTrainer || opts.sport === 'swim') return null
  // 2 m hysteresis reproduces intervals' gain within ~2 % on flat and hilly courses.
  const TH = 2
  let gain = 0
  let lo = f.altitude[0]!
  let hi = lo
  for (const v of f.altitude) {
    if (v > hi) hi = v
    if (v < lo) lo = v
    if (v - lo > TH) {
      gain += v - lo
      lo = v
      hi = v
    } else if (hi - v > TH) {
      hi = v
      lo = v
    }
  }
  const range = Math.max(...f.altitude) - Math.min(...f.altitude)
  const out: Record<string, unknown> = {
    deviceGainM: round(opts.deviceGainM ?? null),
    streamGainM: Math.round(gain),
    rangeM: Math.round(range),
    source: f.altitudeSource,
    mPerKm: distM > 500 ? round(((opts.deviceGainM ?? gain) / distM) * 1000, 1) : null,
  }
  if (gain > range * 4) out.note = 'gain ≫ range: flat/undulating course, gain is mostly altimeter noise'
  if (f.altitudeSource !== 'fixed_altitude') {
    out.warning = 'raw barometric altitude: gradients unreliable at segment scale, do not grade-adjust on it'
  }
  return out
}

export function summarizeStreams(f: StreamFields, opts: StreamSummaryOptions) {
  const { sport, metrics } = opts
  const n = f.time.length
  const swim = sport === 'swim'
  // Trainer rides often carry an all-zero virtual speed: fall back to power.
  const velocity = f.velocity && Math.max(...f.velocity) >= 0.5 ? f.velocity : null
  const moving = velocity
    ? movingSeconds(f.time, velocity, swim ? MOVING_MIN_MPS_SWIM : MOVING_MIN_MPS)
    : movingSeconds(f.time, f.watts ? f.watts.map((w) => (w > 0 ? 1 : 0)) : null, 0.5)
  const durationSec = Math.round(f.time[n - 1]! - f.time[0]!)
  const movingSec = Math.round(moving.reduce((a, b) => a + b, 0))
  const stoppedPct = durationSec > 0 ? Math.max(0, Math.round((1 - movingSec / durationSec) * 100)) : 0
  const distM = f.distance ? f.distance[n - 1]! - f.distance[0]! : 0
  const hr = swim ? null : f.hr

  const elev = elevation(f, opts, distM)

  // ── decoupling ────────────────────────────────────────────────────────
  let decoupling: Decoupling | null = null
  const output = f.watts && sport === 'bike' ? f.watts : velocity
  if (hr && output && !swim) {
    const metric = f.watts && sport === 'bike' ? 'pw:hr' : 'speed:hr'
    const skip = movingSec >= 50 * 60 ? WARMUP_SKIP_SEC : 0
    let cum = 0
    const half = skip + (movingSec - skip) / 2
    const acc = [
      { o: 0, h: 0, w: 0 },
      { o: 0, h: 0, w: 0 },
    ]
    let hrOk = 0
    for (let i = 0; i < n; i++) {
      const w = moving[i]!
      if (w <= 0) continue
      cum += w
      if (hr[i]! > 40) hrOk += w
      if (cum <= skip || hr[i]! <= 40 || !(output[i]! > 0)) continue
      const a = acc[cum <= half ? 0 : 1]!
      a.o += output[i]! * w
      a.h += hr[i]! * w
      a.w += w
    }
    const ef = (a: { o: number; h: number; w: number }) => (a.w > 60 && a.h > 0 ? a.o / a.h : null)
    const ef1 = ef(acc[0]!)
    const ef2 = ef(acc[1]!)
    const why: string[] = []
    if (opts.structured) why.push('structured/interval session')
    if (stoppedPct >= HARD_STOP_PCT) why.push(`${stoppedPct}% stopped`)
    if (movingSec < MIN_STEADY_SEC) why.push('under 20 min moving')
    if (movingSec > 0 && hrOk / movingSec < 0.8) why.push('HR drop-outs')
    if (sport === 'run' && isNum(elev?.mPerKm as number) && (elev!.mPerKm as number) > 15) {
      why.push('hilly run: speed:HR confounded by terrain')
    }
    if (sport === 'run' && velocity && !why.some((w) => w.startsWith('hilly'))) {
      const cv = blockCv(f.time, velocity, moving, 120)
      if (cv !== null && cv > 0.12) why.push(`pace varies ${Math.round(cv * 100)}% between 2-min blocks: not a steady effort`)
    }
    if (sport === 'bike' && f.watts) {
      const np = normalizedPower(f.time, f.watts)
      const avg = f.watts.reduce((a, b) => a + b, 0) / f.watts.length
      if (np && avg > 0 && np / avg > 1.15 && !opts.isTrainer) why.push(`VI ${round(np / avg, 2)}: not a steady effort`)
    }
    const reliable = why.length === 0 && ef1 !== null && ef2 !== null
    decoupling = {
      metric,
      pct: ef1 && ef2 ? round(((ef1 - ef2) / ef1) * 100, 1) : null,
      firstHalfEf: round(ef1, metric === 'pw:hr' ? 2 : 4),
      secondHalfEf: round(ef2, metric === 'pw:hr' ? 2 : 4),
      reliable,
      why: why.length ? why : undefined,
      note: reliable
        ? '<5% well coupled; >5% drift (fatigue, heat, fuelling)'
        : 'UNRELIABLE: do not quote this number as fatigue',
    }
  }

  // ── splits (moving pace) ──────────────────────────────────────────────
  let splits: { every: string; cols: string[]; rows: (string | number | null)[][] } | null = null
  if (!swim && f.distance && distM > 300) {
    const { splits: rows, splitDistM } = computeSplits(
      { time: f.time, distance: f.distance, velocity, heartrate: hr, power: f.watts, cadence: f.cadence, altitude: f.altitude },
      MOVING_MIN_MPS,
    )
    const bike = sport === 'bike'
    const cols = bike ? ['n', 'km', 'kmh', 'w', 'hr', 'elev'] : ['n', 'km', 'pace', 'hr', 'cad', 'elev']
    splits = {
      every: `${splitDistM / 1000} km`,
      cols,
      rows: rows.slice(0, 30).map((s) => {
        const kmv = round((s.distanceM ?? 0) / 1000, 2)
        const elevD = opts.isTrainer ? null : s.elevDeltaM
        return bike
          ? [s.n, kmv, round((s.avgSpeed ?? 0) * 3.6, 1), s.avgPower, s.avgHr, elevD]
          : [s.n, kmv, s.avgSpeed ? clock(1000 / s.avgSpeed) : null, s.avgHr, s.avgCadence, elevD]
      }),
    }
  }

  // ── zones ─────────────────────────────────────────────────────────────
  const zones: Record<string, unknown> = {}
  if (sport === 'run') {
    if (hr) zones.hr = zoneTime(hr, moving, metrics.hrZones, (v) => v, (v) => v > 40)
    if (velocity) zones.pace = zoneTime(velocity, moving, metrics.paceZones, (v) => 1000 / v, (v) => v > 0.5)
  } else if (sport === 'bike' && f.watts) {
    zones.power = zoneTime(f.watts, moving, metrics.powerZones, (v) => v, () => true)
  }

  // ── power curve ───────────────────────────────────────────────────────
  let powerCurve: Record<string, number | null> | null = null
  if (f.watts && sport === 'bike' && (opts.powerCurve ?? true)) {
    powerCurve = {}
    for (const [sec, label] of [
      [60, '1m'],
      [300, '5m'],
      [600, '10m'],
      [1200, '20m'],
      [1800, '30m'],
      [3600, '60m'],
    ] as const) {
      if (durationSec >= sec * 0.9) powerCurve[label] = bestMean(f.time, f.watts, sec)
    }
    if (powerCurve['20m']) {
      powerCurve.ftpEst20m = Math.round(powerCurve['20m'] * 0.95)
      if (metrics.ftpWatts) powerCurve.best20mPctFtp = Math.round((powerCurve['20m'] / metrics.ftpWatts) * 100)
    }
  }

  const avgMovingSpeed = movingSec > 0 && distM > 0 ? distM / movingSec : null
  return {
    durationSec,
    movingSec,
    stoppedPct,
    movingPace: avgMovingSpeed
      ? swim
        ? pacePer100(100 / avgMovingSpeed)
        : sport === 'bike'
          ? `${round(avgMovingSpeed * 3.6, 1)} km/h`
          : pacePerKm(1000 / avgMovingSpeed)
      : null,
    elevation: elev,
    decoupling,
    splits,
    zones,
    powerCurve,
  }
}

export type StreamSummary = ReturnType<typeof summarizeStreams>

type SummaryGroup = { count: number; intensity: number | null; unit: 'w' | 'bpm' | null }

/** "6x 4m59s 141bpm" → { count: 6, intensity: 141, unit: 'bpm' }. */
export function parseSummaryGroup(s: string): SummaryGroup | null {
  const m = s.match(/^\s*(\d+)\s*x\s*\S+(?:\s+(\d+(?:\.\d+)?)\s*(w|bpm))?/i)
  if (!m) return null
  return { count: Number(m[1]), intensity: m[2] ? Number(m[2]) : null, unit: m[3] ? (m[3].toLowerCase() as 'w' | 'bpm') : null }
}

/**
 * Session looks structured (intervals / reps / drills) from its title or
 * intervals' `interval_summary`. The summary also lists plain auto-laps
 * ("8x 6m30s 127bpm" for a steady 8 km), so a single repeated group is NOT
 * structure; it takes two repeated groups whose intensity differs by ≥ 8 %
 * (work vs recovery).
 */
export function looksStructured(title: string | null | undefined, intervalSummary: string[] | null): boolean {
  if (
    /\b(\d+\s*[x×]\s*\d+|intervals?|track|reps?|tempo|threshold|vo2|fartlek|drills?|sweet ?spot|css|openers?|strides?)\b/i.test(
      title ?? '',
    )
  ) {
    return true
  }
  const groups = (intervalSummary ?? [])
    .map(parseSummaryGroup)
    .filter((g): g is SummaryGroup => g !== null && g.count >= 2 && g.intensity !== null)
  for (let i = 0; i < groups.length; i++) {
    for (let j = i + 1; j < groups.length; j++) {
      const a = groups[i]!
      const b = groups[j]!
      if (a.unit === b.unit && Math.abs(a.intensity! - b.intensity!) / Math.min(a.intensity!, b.intensity!) >= 0.08) return true
    }
  }
  return false
}

/** interval_summary worth showing: real structure only, and never pool HR. */
export function structureHint(sport: string, title: string | null | undefined, summary: string[] | null): string[] | null {
  if (!summary?.length) return null
  if (sport === 'swim') return summary.map((s) => s.replace(/\s+\d+\s*bpm/i, ''))
  return looksStructured(title, summary) ? summary : null
}
