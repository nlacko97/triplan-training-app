/**
 * Activity-detail analysis — pure, dependency-free, shared by the server
 * (streams endpoint: splits, peaks) and the client (activity page: work
 * interval detection, rep summary, the one-line verdict). Lives next to
 * align.ts for the same reason: the page imports it via `~~/server/...`.
 *
 * Moving time rule: every pace / speed here is computed over MOVING samples
 * only — a sample counts when the athlete was moving (speed ≥ MOVING_MIN_MPS)
 * and the time stream has no recording gap. A lap with a traffic-light stop
 * therefore shows its true running pace, not an inflated one.
 */
import type { LapStats, PeakEfforts, ReplayLap, Split } from './types'

export const MOVING_MIN_MPS = 0.5
/** Pool swims crawl along at < 0.5 m/s while drilling; be lenient. */
export const MOVING_MIN_MPS_SWIM = 0.15
/** A jump in the time stream bigger than this is a recording pause, not moving time. */
export const MAX_SAMPLE_GAP_S = 10

type Sport = 'swim' | 'bike' | 'run' | 'strength' | 'ski' | 'basketball' | 'climbing' | 'other'

// ── Moving time ───────────────────────────────────────────────────────────

/**
 * Seconds each sample contributes to MOVING time (0 when stopped or across a
 * recording gap). Without a velocity stream every regular sample counts.
 */
export function movingSeconds(
  time: number[],
  velocity: (number | null)[] | null,
  minSpeed = MOVING_MIN_MPS,
): number[] {
  const n = time.length
  const out: number[] = new Array(n).fill(0)
  for (let i = 1; i < n; i++) {
    const dt = time[i]! - time[i - 1]!
    if (!(dt > 0) || dt > MAX_SAMPLE_GAP_S) continue
    if (velocity) {
      const v = velocity[i]
      if (v == null || v < minSpeed) continue
    }
    out[i] = dt
  }
  return out
}

// ── Range statistics (splits) ─────────────────────────────────────────────

export type StreamSet = {
  time: number[]
  /** Cumulative metres. */
  distance: number[] | null
  velocity: number[] | null
  heartrate: number[] | null
  power: number[] | null
  cadence: number[] | null
  altitude: number[] | null
}

function meanOver(xs: number[] | null, w: number[], i0: number, i1: number, min = 0): number | null {
  if (!xs) return null
  let s = 0
  let c = 0
  for (let i = i0; i <= i1; i++) {
    const v = xs[i]
    const wi = w[i]!
    if (v == null || !(v > min) || wi <= 0) continue
    s += v * wi
    c += wi
  }
  return c > 0 ? s / c : null
}

/** Statistics for samples [i0, i1] — moving-weighted averages, moving pace. */
export function rangeStats(s: StreamSet, moving: number[], i0: number, i1: number): LapStats {
  const t = s.time
  let movingSec = 0
  for (let i = i0 + 1; i <= i1; i++) movingSec += moving[i]!
  const elapsedSec = Math.max(0, t[i1]! - t[i0]!)
  const distanceM = s.distance ? Math.max(0, s.distance[i1]! - s.distance[i0]!) : null
  let maxHr: number | null = null
  if (s.heartrate) for (let i = i0; i <= i1; i++) if (s.heartrate[i]! > (maxHr ?? 0)) maxHr = s.heartrate[i]!
  // Power averages count coasting zeros (that's what a power meter means) but
  // only over moving samples; HR/cadence ignore drop-outs.
  let pSum = 0
  let pW = 0
  if (s.power) {
    for (let i = i0; i <= i1; i++) {
      const wi = moving[i]!
      if (wi <= 0) continue
      pSum += Math.max(0, s.power[i] ?? 0) * wi
      pW += wi
    }
  }
  const alt0 = s.altitude?.[i0]
  const alt1 = s.altitude?.[i1]
  return {
    movingSec: Math.round(movingSec),
    elapsedSec: Math.round(elapsedSec),
    distanceM: distanceM !== null ? Math.round(distanceM) : null,
    avgPower: pW > 0 ? Math.round(pSum / pW) : null,
    np: null,
    avgHr: round(meanOver(s.heartrate, moving, i0, i1, 30)),
    maxHr: maxHr !== null ? Math.round(maxHr) : null,
    avgSpeed: distanceM !== null && movingSec > 0 ? distanceM / movingSec : null,
    gapSpeed: null,
    avgCadence: round(meanOver(s.cadence, moving, i0, i1, 0)),
    elevDeltaM: alt0 != null && alt1 != null ? Math.round(alt1 - alt0) : null,
  }
}

function round(v: number | null): number | null {
  return v === null ? null : Math.round(v)
}

/** Split length by total distance: km for normal sessions, 5/10 km for long ones. */
export function splitLengthFor(totalM: number): number {
  return totalM < 30000 ? 1000 : totalM < 100000 ? 5000 : 10000
}

/**
 * Distance splits from full-resolution streams (needs a cumulative distance
 * stream). Moving pace per split; the trailing partial split is kept if it is
 * at least 100 m.
 */
export function computeSplits(s: StreamSet, minSpeed = MOVING_MIN_MPS): { splits: Split[]; splitDistM: number } {
  const dist = s.distance
  const n = s.time.length
  if (!dist || n < 10) return { splits: [], splitDistM: 1000 }
  const total = dist[n - 1]!
  if (total < 300) return { splits: [], splitDistM: 1000 }
  const splitDistM = splitLengthFor(total)
  const moving = movingSeconds(s.time, s.velocity, minSpeed)
  const t0 = s.time[0]!
  const splits: Split[] = []
  let i0 = 0
  for (let k = 1; splits.length < 200; k++) {
    const target = k * splitDistM
    let i1 = n - 1
    if (target < total) {
      // First sample at/after the split boundary.
      let j = i0
      while (j < n - 1 && dist[j]! < target) j++
      i1 = j
    }
    const st = rangeStats(s, moving, i0, i1)
    if ((st.distanceM ?? 0) < 100) break
    splits.push({ ...st, n: k, start: s.time[i0]! - t0, end: s.time[i1]! - t0 })
    if (target >= total || i1 >= n - 1) break
    i0 = i1
  }
  return { splits, splitDistM }
}

// ── Peaks ─────────────────────────────────────────────────────────────────

// ── Maxima + time in pace zones ──────────────────────────────────────────

/** Highest value of the running median over `win` samples (a median drops single GPS / sensor spikes). */
function rollingMedianMax(arr: (number | null)[] | null, win: number): number | null {
  if (!arr || arr.length === 0) return null
  let best: number | null = null
  for (let i = 0; i + win <= arr.length; i++) {
    const w = arr.slice(i, i + win)
    if (w.some((v) => v == null || !Number.isFinite(v))) continue
    const sorted = (w as number[]).sort((a, b) => a - b)
    const med = sorted[Math.floor(win / 2)]!
    if (best === null || med > best) best = med
  }
  return best
}

/** Session maxima from full-resolution streams: 1 s power; cadence and speed as a 3-sample median. */
export function computeMaxima(s: { power: (number | null)[] | null; cadence: (number | null)[] | null; velocity: (number | null)[] | null }): {
  power: number | null
  cadence: number | null
  speed: number | null
} {
  const p = rollingMedianMax(s.power, 1)
  const c = rollingMedianMax(s.cadence, 3)
  const v = rollingMedianMax(s.velocity, 3)
  return {
    power: p !== null && p > 0 ? Math.round(p) : null,
    cadence: c !== null && c > 0 ? Math.round(c) : null,
    speed: v !== null && v > 0 ? Math.round(v * 100) / 100 : null,
  }
}

/**
 * Moving seconds spent in each pace band. Bands are seconds per km with
 * `low` = the fast end and `high` = the slow end (Infinity for the slowest),
 * as `derivePaceZones` (shared/schemas/zones.ts) returns them, so the activity
 * page uses exactly the zones shown in Settings.
 */
export function timeInPaceZones(
  time: number[],
  velocity: (number | null)[],
  bands: { low: number; high: number }[],
  minSpeed = MOVING_MIN_MPS,
): number[] {
  const pace = velocity.map((v) => (v != null && v > 0 ? 1000 / v : null))
  return timeInBands(time, pace, bands, movingSeconds(time, velocity, minSpeed))
}

/**
 * Moving seconds in each heart-rate band (`low` ≤ bpm < `high`), with the
 * bands from `deriveHrZones` (the app's Settings zones). Without a velocity
 * stream (trainer, pool) every regular sample counts.
 */
export function timeInHrZones(
  time: number[],
  heartrate: (number | null)[],
  velocity: (number | null)[] | null,
  bands: { low: number; high: number }[],
  minSpeed = MOVING_MIN_MPS,
): number[] {
  return timeInBands(time, heartrate, bands, movingSeconds(time, velocity, minSpeed))
}

function timeInBands(time: number[], values: (number | null)[], bands: { low: number; high: number }[], moving: number[]): number[] {
  const out = bands.map(() => 0)
  for (let i = 1; i < time.length; i++) {
    const dt = moving[i]!
    const x = values[i]
    if (!dt || x == null || !(x > 0)) continue
    const z = bands.findIndex((b) => x >= b.low && x < b.high)
    if (z >= 0) out[z]! += dt
  }
  return out.map((x) => Math.round(x))
}

export const PEAK_POWER_WINDOWS = [5, 15, 30, 60, 120, 300, 600, 1200, 1800, 3600, 5400, 7200]
export const PEAK_RUN_DISTANCES = [400, 1000, 1609, 5000, 10000, 21097]
export const PEAK_SWIM_DISTANCES = [100, 200, 400, 1000, 1500]

/**
 * Best mean power over each window (time-based, so gaps count as zero output
 * — the same convention as intervals.icu power curves) and the fastest
 * elapsed time over standard distances.
 */
export function computePeaks(
  sport: Sport,
  time: number[],
  power: number[] | null,
  distance: number[] | null,
): PeakEfforts {
  const out: PeakEfforts = { power: [], distance: [] }
  const n = time.length
  if (n < 2) return out
  const total = time[n - 1]! - time[0]!

  if (power && sport === 'bike') {
    // Resample to 1 Hz (forward-fill within gaps ≤ MAX_SAMPLE_GAP_S, else 0).
    const secs = Math.floor(total) + 1
    const p1 = new Float64Array(secs)
    let j = 0
    for (let s = 0; s < secs; s++) {
      const ts = time[0]! + s
      while (j < n - 1 && time[j + 1]! <= ts) j++
      const gap = j < n - 1 ? time[j + 1]! - time[j]! : 1
      p1[s] = gap > MAX_SAMPLE_GAP_S && ts - time[j]! > 1 ? 0 : Math.max(0, power[j] ?? 0)
    }
    const prefix = new Float64Array(secs + 1)
    for (let s = 0; s < secs; s++) prefix[s + 1] = prefix[s]! + p1[s]!
    for (const w of PEAK_POWER_WINDOWS) {
      if (w > secs) break
      let best = 0
      for (let s = w; s <= secs; s++) {
        const m = (prefix[s]! - prefix[s - w]!) / w
        if (m > best) best = m
      }
      if (best > 0) out.power.push({ secs: w, watts: Math.round(best) })
    }
  }

  if (distance && (sport === 'run' || sport === 'swim')) {
    const targets = sport === 'run' ? PEAK_RUN_DISTANCES : PEAK_SWIM_DISTANCES
    const totalD = distance[n - 1]!
    for (const d of targets) {
      if (d > totalD) break
      let best = Infinity
      let lo = 0
      for (let hi = 1; hi < n; hi++) {
        while (lo < hi && distance[hi]! - distance[lo + 1]! >= d) lo++
        if (distance[hi]! - distance[lo]! >= d) {
          const dt = time[hi]! - time[lo]!
          if (dt > 0 && dt < best) best = dt
        }
      }
      if (Number.isFinite(best)) out.distance.push({ meters: d, secs: Math.round(best) })
    }
  }
  return out
}

// ── Work interval detection ───────────────────────────────────────────────

/** The intensity a lap is ranked by: power (bike), moving speed (run/swim), else HR. */
export function lapIntensity(lap: ReplayLap, sport: Sport): number | null {
  const s = lap.stats
  if (!s) return null
  if (sport === 'bike' && s.avgPower) return s.avgPower
  if ((sport === 'run' || sport === 'swim') && (s.gapSpeed || s.avgSpeed)) return s.gapSpeed ?? s.avgSpeed
  return s.avgHr
}

export type WorkDetection = {
  /** Indices into `laps` of the work efforts. */
  work: number[]
  /** True when the session has real structure (work vs easy), not just auto-laps. */
  structured: boolean
  /** How the work set was found. */
  method: 'intervals' | 'clustered' | 'none'
}

/**
 * Which laps are the work? intervals.icu labels WORK/RECOVERY when it detects
 * structure — trust that when both types are present. Device laps arrive all
 * as WORK, so cluster them by intensity (1-D 2-means) and accept the split
 * when the hard group is clearly harder (≥ 12 %) than the easy group.
 * Swim recoveries (0 m) are always rest.
 */
export function detectWork(laps: ReplayLap[], sport: Sport): WorkDetection {
  const none: WorkDetection = { work: [], structured: false, method: 'none' }
  if (laps.length < 2 || laps[0]!.source === 'splits') return none

  if (sport === 'swim') {
    const work = laps.map((l, i) => ({ l, i })).filter(({ l }) => (l.stats?.distanceM ?? l.distanceM ?? 0) > 20).map(({ i }) => i)
    return { work, structured: work.length >= 2, method: 'intervals' }
  }

  const types = new Set(laps.map((l) => l.type))
  if (types.has('WORK') && types.size > 1) {
    const work = laps.map((l, i) => (l.type === 'WORK' ? i : -1)).filter((i) => i >= 0)
    // A couple of short surges in a long endurance ride is not a workout:
    // demand real work volume before calling the session structured.
    const span = laps[laps.length - 1]!.end - laps[0]!.start
    const workSec = work.reduce((s, i) => s + (laps[i]!.end - laps[i]!.start), 0)
    if (workSec < Math.max(MIN_WORK_SEC, span * MIN_WORK_SHARE)) return none
    return { work, structured: work.length >= 1, method: 'intervals' }
  }

  const vals = laps.map((l) => lapIntensity(l, sport))
  const pts = vals.map((v, i) => ({ v, i, d: laps[i]!.end - laps[i]!.start })).filter((p): p is { v: number; i: number; d: number } => p.v !== null && p.d >= 20)
  if (pts.length < 3) return none
  const sorted = pts.map((p) => p.v).sort((a, b) => a - b)
  // 1-D 2-means: try every split point, keep the one minimising within-group variance.
  let bestCut = -1
  let bestCost = Infinity
  for (let k = 1; k < sorted.length; k++) {
    const a = sorted.slice(0, k)
    const b = sorted.slice(k)
    const cost = variance(a) * a.length + variance(b) * b.length
    if (cost < bestCost) {
      bestCost = cost
      bestCut = k
    }
  }
  if (bestCut <= 0) return none
  const lowMean = mean(sorted.slice(0, bestCut))
  const highMean = mean(sorted.slice(bestCut))
  if (!(lowMean > 0) || highMean / lowMean < 1.12) return none
  const threshold = (sorted[bestCut - 1]! + sorted[bestCut]!) / 2
  const work = pts.filter((p) => p.v >= threshold).map((p) => p.i)
  if (work.length < 2) return none
  // Work must not be (nearly) the whole session — that's just a faster half.
  const totalDur = laps[laps.length - 1]!.end - laps[0]!.start
  const workDur = work.reduce((s, i) => s + (laps[i]!.end - laps[i]!.start), 0)
  if (totalDur > 0 && workDur / totalDur > 0.8) return none
  if (workDur < Math.max(MIN_WORK_SEC, totalDur * MIN_WORK_SHARE)) return none
  return { work, structured: true, method: 'clustered' }
}

/** Minimum work volume for a session to count as structured. */
export const MIN_WORK_SEC = 6 * 60
export const MIN_WORK_SHARE = 0.12

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((s, x) => s + x, 0) / xs.length : 0
}
function variance(xs: number[]): number {
  if (xs.length < 2) return 0
  const m = mean(xs)
  return xs.reduce((s, x) => s + (x - m) ** 2, 0) / xs.length
}

// ── Rep summary ───────────────────────────────────────────────────────────

export type RepGroup = { count: number; durationSec: number | null; distanceM: number | null }

export type RepSummary = {
  count: number
  /** Consecutive reps of similar size, e.g. 3×1 km, 4×600 m. */
  groups: RepGroup[]
  /** Moving-time-weighted mean over the reps. */
  avgPower: number | null
  avgSpeed: number | null
  avgHr: number | null
  /** Mean rep intensity ÷ threshold (FTP or threshold speed). */
  pctThreshold: number | null
  /** Last rep vs first rep intensity, %, negative = faded. */
  fadePct: number | null
  minDurationSec: number
  maxDurationSec: number
}

/** Round a rep distance to something a coach would write (100 m, 600 m, 1 km). */
export function niceRepDistance(m: number): number {
  if (m < 150) return Math.round(m / 25) * 25
  if (m < 1200) return Math.round(m / 50) * 50
  return Math.round(m / 100) * 100
}

/** Round a rep duration: 10 s steps below 3 min, 30 s steps below 15 min, else whole minutes. */
export function niceRepDuration(s: number): number {
  if (s < 180) return Math.round(s / 10) * 10
  if (s < 900) return Math.round(s / 30) * 30
  return Math.round(s / 60) * 60
}

export function summarizeReps(
  laps: ReplayLap[],
  work: number[],
  sport: Sport,
  thresholds: { ftp: number | null; thresholdSpeed: number | null },
): RepSummary | null {
  if (work.length === 0) return null
  const reps = work.map((i) => laps[i]!).filter((l) => l.stats)
  if (reps.length === 0) return null
  const byDistance = sport === 'run' || sport === 'swim'
  // Group similar reps (not just consecutive ones, like intervals.icu's
  // "3x 9m58s, 2x 4m52s"): same rounded distance for run/swim, duration within
  // 15 % for rides. Groups keep first-appearance order.
  const groups: RepGroup[] = []
  const refs: number[] = []
  for (const r of reps) {
    const dur = r.stats!.movingSec ?? r.end - r.start
    const dist = r.stats!.distanceM ?? r.distanceM
    if (byDistance && dist) {
      const key = niceRepDistance(dist)
      const g = groups.find((x) => x.distanceM === key)
      if (g) g.count++
      else groups.push({ count: 1, durationSec: null, distanceM: key })
    } else {
      const gi = groups.findIndex((x, i) => x.durationSec !== null && Math.abs(dur - refs[i]!) <= refs[i]! * 0.15)
      if (gi >= 0) groups[gi]!.count++
      else {
        groups.push({ count: 1, durationSec: niceRepDuration(dur), distanceM: null })
        refs[groups.length - 1] = dur
      }
    }
  }
  let wSum = 0
  let pSum = 0
  let pW = 0
  let hSum = 0
  let hW = 0
  let dSum = 0
  for (const r of reps) {
    const s = r.stats!
    const w = s.movingSec ?? r.end - r.start
    wSum += w
    if (s.avgPower) {
      pSum += s.avgPower * w
      pW += w
    }
    if (s.avgHr) {
      hSum += s.avgHr * w
      hW += w
    }
    dSum += s.distanceM ?? 0
  }
  const avgPower = pW > 0 ? Math.round(pSum / pW) : null
  const avgSpeed = byDistance && wSum > 0 && dSum > 0 ? dSum / wSum : null
  let pctThreshold: number | null = null
  if (sport === 'bike' && avgPower && thresholds.ftp) pctThreshold = avgPower / thresholds.ftp
  else if (byDistance && avgSpeed && thresholds.thresholdSpeed) pctThreshold = avgSpeed / thresholds.thresholdSpeed
  const first = lapIntensity(reps[0]!, sport)
  const last = lapIntensity(reps[reps.length - 1]!, sport)
  // Fade only makes sense between comparable reps (same group).
  const comparable = groups.length === 1 && reps.length >= 3
  const fadePct = comparable && first && last ? ((last - first) / first) * 100 : null
  const durs = reps.map((r) => r.stats!.movingSec ?? r.end - r.start)
  return {
    count: reps.length,
    groups,
    avgPower,
    avgSpeed,
    avgHr: hW > 0 ? Math.round(hSum / hW) : null,
    pctThreshold,
    fadePct: fadePct !== null ? Math.round(fadePct * 10) / 10 : null,
    minDurationSec: Math.min(...durs),
    maxDurationSec: Math.max(...durs),
  }
}

// ── Formatting (verdict copy) ─────────────────────────────────────────────

export function fmtClock(sec: number): string {
  const s = Math.max(0, Math.round(sec))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const r = s % 60
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
  return `${m}:${String(r).padStart(2, '0')}`
}

/** 600 → "10′", 90 → "90″", 150 → "2′30″", 4500 → "1h15". */
export function fmtRepDuration(sec: number): string {
  const s = Math.round(sec)
  if (s < 120 && s % 60 !== 0) return `${s}″`
  if (s >= 3600) {
    const h = Math.floor(s / 3600)
    const m = Math.round((s % 3600) / 60)
    return m ? `${h}h${String(m).padStart(2, '0')}` : `${h}h`
  }
  const m = Math.floor(s / 60)
  const r = s % 60
  return r ? `${m}′${String(r).padStart(2, '0')}″` : `${m}′`
}

export function fmtRepDistance(m: number): string {
  if (m >= 1000 && m % 100 === 0) return `${(m / 1000).toFixed(m % 1000 === 0 ? 0 : 1)} km`
  return `${m} m`
}

/** Pace for a speed: run → m:ss/km, swim → m:ss/100m. */
export function fmtPace(speed: number, sport: Sport): string {
  if (!(speed > 0)) return '—'
  const per = sport === 'swim' ? 100 : 1000
  const sec = Math.round(per / speed)
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
}

export function describeGroups(groups: RepGroup[]): string {
  return groups
    .map((g) => {
      const size = g.distanceM ? fmtRepDistance(g.distanceM) : g.durationSec ? fmtRepDuration(g.durationSec) : '?'
      return `${g.count}×${size}`
    })
    .join(', ')
}

// ── Verdict ───────────────────────────────────────────────────────────────

export type SessionKind =
  | 'race'
  | 'recovery'
  | 'endurance'
  | 'long'
  | 'tempo'
  | 'sweetspot'
  | 'threshold'
  | 'vo2'
  | 'anaerobic'
  | 'hard'
  | 'intervals'
  | 'swim'
  | 'strength'
  | 'other'

export type VerdictInput = {
  sport: Sport
  title: string
  movingSec: number | null
  distanceM: number | null
  /** Intensity factor as a FRACTION (0.67). */
  intensity: number | null
  np: number | null
  ftp: number | null
  avgSpeed: number | null
  thresholdSpeed: number | null
  decoupling: number | null
  variabilityIndex: number | null
  isRace: boolean
  rpe: number | null
  /** Seconds per zone, low → high (power for bike when available, else HR). */
  zoneSeconds: number[] | null
  reps: RepSummary | null
  structured: boolean
}

export type Verdict = {
  kind: SessionKind
  /** Short session-type label for the eyebrow, e.g. "Threshold intervals". */
  label: string
  /** One sentence: what it was and how it went. */
  headline: string
  tone: 'positive' | 'neutral' | 'warn'
}

const KIND_LABEL: Record<SessionKind, string> = {
  race: 'Race',
  recovery: 'Recovery',
  endurance: 'Endurance',
  long: 'Long endurance',
  tempo: 'Tempo',
  sweetspot: 'Sweet spot',
  threshold: 'Threshold',
  vo2: 'VO₂max',
  anaerobic: 'Anaerobic',
  hard: 'Hard effort',
  intervals: 'Intervals',
  swim: 'Swim set',
  strength: 'Strength',
  other: 'Session',
}

/** Rep intensity band from % of threshold (FTP or threshold speed). */
export function bandFor(pct: number, sport: Sport): SessionKind {
  if (sport === 'bike') {
    if (pct < 0.76) return 'endurance'
    if (pct < 0.88) return 'tempo'
    if (pct < 0.95) return 'sweetspot'
    if (pct < 1.06) return 'threshold'
    if (pct < 1.2) return 'vo2'
    return 'anaerobic'
  }
  // Speed ratios compress: 5 % faster than threshold pace is already VO₂ work.
  if (pct < 0.85) return 'endurance'
  if (pct < 0.95) return 'tempo'
  if (pct < 1.03) return 'threshold'
  if (pct < 1.12) return 'vo2'
  return 'anaerobic'
}

function zoneSplit(z: number[] | null): { low: number; mid: number; high: number; z1: number } | null {
  if (!z || z.length < 4) return null
  const total = z.reduce((s, x) => s + x, 0)
  if (total <= 0) return null
  const z1 = z[0]! / total
  const low = (z[0]! + z[1]!) / total
  const mid = z[2]! / total
  return { low, mid, high: Math.max(0, 1 - low - mid), z1 }
}

function longFor(sport: Sport): number {
  return sport === 'bike' ? 120 * 60 : sport === 'run' ? 80 * 60 : sport === 'swim' ? 75 * 60 : 180 * 60
}

/** Steady-state session type from IF (bike) or zone distribution. */
export function steadyKind(i: VerdictInput): SessionKind {
  const dur = i.movingSec ?? 0
  if (i.sport === 'bike' && i.intensity) {
    const f = i.intensity
    if (f < 0.65) return dur < 75 * 60 ? 'recovery' : dur >= longFor('bike') ? 'long' : 'endurance'
    if (f < 0.8) return dur >= longFor('bike') ? 'long' : 'endurance'
    if (f < 0.88) return 'tempo'
    if (f < 0.95) return 'sweetspot'
    return 'hard'
  }
  const z = zoneSplit(i.zoneSeconds)
  if (z) {
    if (z.high >= 0.25) return 'hard'
    if (z.high + z.mid >= 0.4) return 'tempo'
    if (z.z1 >= 0.7 && dur < 50 * 60) return 'recovery'
    return dur >= longFor(i.sport) ? 'long' : 'endurance'
  }
  if (i.intensity) {
    if (i.intensity >= 0.95) return 'hard'
    if (i.intensity >= 0.85) return 'tempo'
  }
  return dur >= longFor(i.sport) ? 'long' : 'endurance'
}

function decouplingClause(d: number | null): { text: string; tone: Verdict['tone'] } | null {
  if (d === null || !Number.isFinite(d)) return null
  const a = Math.abs(d)
  const v = `${a.toFixed(1)}%`
  if (d < 0 && a >= 5) return { text: `HR fell relative to output (${v}) — likely a strong finish or a cool-down`, tone: 'neutral' }
  if (a < 5) return { text: `decoupling ${v}, well paced`, tone: 'positive' }
  if (a < 10) return { text: `HR drifted ${v} in the second half`, tone: 'warn' }
  return { text: `faded late (decoupling ${v})`, tone: 'warn' }
}

function intensityPhrase(i: VerdictInput, reps: RepSummary): string {
  if (i.sport === 'bike' && reps.avgPower) {
    const pct = reps.pctThreshold ? ` (${Math.round(reps.pctThreshold * 100)}% FTP)` : ''
    return `${reps.avgPower} W${pct}`
  }
  if ((i.sport === 'run' || i.sport === 'swim') && reps.avgSpeed) {
    const unit = i.sport === 'swim' ? '/100m' : '/km'
    const pct = reps.pctThreshold ? ` (${Math.round(reps.pctThreshold * 100)}% of threshold pace)` : ''
    return `${fmtPace(reps.avgSpeed, i.sport)}${unit}${pct}`
  }
  if (reps.avgHr) return `${reps.avgHr} bpm`
  return ''
}

export function repsPhrase(reps: RepSummary): string {
  const g = reps.groups
  if (g.length === 1 || (g.length <= 3 && g.some((x) => x.count >= 2))) return describeGroups(g)
  const lo = fmtRepDuration(niceRepDuration(reps.minDurationSec))
  const hi = fmtRepDuration(niceRepDuration(reps.maxDurationSec))
  return `${reps.count} efforts (${lo}–${hi})`
}

/**
 * The one-line verdict in the hero. Deterministic: same data, same sentence.
 * Priority: race → structured intervals (rep set + intensity + consistency)
 * → steady session (type from IF/zones + decoupling).
 */
export function buildVerdict(i: VerdictInput): Verdict {
  if (i.sport === 'strength') {
    const rpe = i.rpe ? ` at RPE ${Math.round(i.rpe)}` : ''
    const dur = i.movingSec ? `${Math.round(i.movingSec / 60)} min` : 'Session'
    return { kind: 'strength', label: KIND_LABEL.strength, headline: `${dur} of strength work${rpe}.`, tone: 'neutral' }
  }

  if (i.isRace) {
    const d = decouplingClause(i.decoupling)
    const pace =
      i.sport === 'bike' && i.np
        ? `NP ${Math.round(i.np)} W${i.intensity ? `, IF ${i.intensity.toFixed(2)}` : ''}`
        : i.avgSpeed && (i.sport === 'run' || i.sport === 'swim')
          ? `${fmtPace(i.avgSpeed, i.sport)}${i.sport === 'swim' ? '/100m' : '/km'} moving`
          : null
    const parts = [pace, d?.text].filter(Boolean)
    return { kind: 'race', label: 'Race', headline: `Race effort${parts.length ? ` — ${parts.join('; ')}` : ''}.`, tone: d?.tone ?? 'neutral' }
  }

  const reps = i.reps
  if (i.structured && reps && reps.count >= 2) {
    if (i.sport === 'swim') {
      const vol = i.distanceM ? `${(i.distanceM / 1000).toFixed(1)} km` : ''
      const pace = reps.avgSpeed ? ` at ${fmtPace(reps.avgSpeed, 'swim')}/100m` : ''
      const pct = reps.pctThreshold ? ` (${Math.round(reps.pctThreshold * 100)}% of CSS)` : ''
      const band = reps.pctThreshold ? bandFor(reps.pctThreshold, 'swim') : 'swim'
      const label = band === 'swim' || band === 'endurance' ? 'Aerobic swim set' : `${KIND_LABEL[band]} swim set`
      return {
        kind: 'swim',
        label,
        headline: `${vol ? `${vol} in ` : ''}${reps.count} reps${pace}${pct}.`,
        tone: 'neutral',
      }
    }
    const band = reps.pctThreshold ? bandFor(reps.pctThreshold, i.sport) : 'intervals'
    const label = band === 'intervals' ? 'Intervals' : `${KIND_LABEL[band]} intervals`
    let tail = ''
    let tone: Verdict['tone'] = 'neutral'
    if (reps.fadePct !== null) {
      if (reps.fadePct <= -5) {
        tail = `, faded ${Math.abs(reps.fadePct).toFixed(0)}% by the last rep`
        tone = 'warn'
      } else if (reps.fadePct >= 3) {
        tail = ', building rep to rep'
        tone = 'positive'
      } else {
        tail = ', held steady to the last rep'
        tone = 'positive'
      }
    }
    const what = repsPhrase(reps)
    const at = intensityPhrase(i, reps)
    return { kind: band === 'intervals' ? 'intervals' : band, label, headline: `${what}${at ? ` at ${at}` : ''}${tail}.`, tone }
  }

  const kind = steadyKind(i)
  const dur = i.movingSec ? fmtRepDuration(niceRepDuration(i.movingSec)) : null
  const what: Record<SessionKind, string> = {
    race: 'Race effort',
    recovery: 'Easy recovery',
    endurance: 'Steady Z2 endurance',
    long: `Long endurance${dur ? `, ${dur}` : ''}`,
    tempo: 'Tempo effort',
    sweetspot: 'Sweet-spot effort',
    threshold: 'Threshold effort',
    vo2: 'VO₂max effort',
    anaerobic: 'Anaerobic effort',
    hard: 'Hard, sustained effort',
    intervals: 'Intervals',
    swim: 'Swim',
    strength: 'Strength',
    other: 'Session',
  }
  let head = what[kind]
  if (i.sport === 'bike' && i.intensity && kind !== 'long') head += ` — IF ${i.intensity.toFixed(2)}`
  const d = (i.movingSec ?? 0) >= 40 * 60 && kind !== 'recovery' ? decouplingClause(i.decoupling) : null
  const variable = i.sport === 'bike' && (i.variabilityIndex ?? 0) >= 1.15 ? 'variable power (VI ' + i.variabilityIndex!.toFixed(2) + ')' : null
  const clauses = [d?.text, variable].filter(Boolean)
  // Runs/swims often lack decoupling — say how fast it was instead.
  if (!clauses.length && (i.sport === 'run' || i.sport === 'swim') && i.avgSpeed) {
    const pct = i.thresholdSpeed ? `, ${Math.round((i.avgSpeed / i.thresholdSpeed) * 100)}% of threshold` : ''
    clauses.push(`${fmtPace(i.avgSpeed, i.sport)}${i.sport === 'swim' ? '/100m' : '/km'} moving${pct}`)
  }
  const sep = head.includes('—') ? '; ' : ' — '
  return {
    kind,
    label: kind === 'endurance' ? 'Endurance' : KIND_LABEL[kind],
    headline: `${head}${clauses.length ? sep + clauses.join('; ') : ''}.`,
    tone: d?.tone ?? 'neutral',
  }
}

/** Planned vs done duration → compliance %, tone and a short phrase. */
export function planCompliance(plannedMin: number | null, actualMin: number | null): {
  pct: number
  tone: 'positive' | 'warn' | 'danger'
  phrase: string
} | null {
  if (!plannedMin || !actualMin || plannedMin <= 0) return null
  const pct = Math.round((actualMin / plannedMin) * 100)
  if (pct > 115) return { pct, tone: 'warn', phrase: 'over plan' }
  if (pct >= 90) return { pct, tone: 'positive', phrase: 'on plan' }
  if (pct >= 70) return { pct, tone: 'warn', phrase: 'short of plan' }
  return { pct, tone: 'danger', phrase: 'cut short' }
}
