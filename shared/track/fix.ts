import { fitStadium, lapFraction, laneFromLapLength, laneLengthM, MAX_LANE, projector, residualM, toStadium, type StadiumFit, type XY } from './geometry'

/**
 * Track correction, pure. Watches without a track mode (and phones) read a
 * 400 m track long: the GPS trace drifts outward and zig-zags, so a 1 km rep
 * can show as 1.10 km. The LAP COUNT around the oval survives that noise
 * (it matched a Track Run watch beside it to 0.02 laps per rep), so the true
 * distance is laps × the lane's lap length.
 *
 * A fix stores a compact series (about every 5 s): elapsed time, stream index,
 * the watch's distance, metres off the track, laps on the track. Any lane's
 * corrected distance is `off + laps × laneLength(lane)`, so changing the lane
 * needs no new GPS fetch, and readers map a watch distance (laps, intervals,
 * streams) to the corrected one by interpolation.
 */

export const TRACK_FIX_VERSION = 2

/** Only a correction of at least this share is applied without the athlete choosing a lane (lane 1 vs 2 is already 1.8%). */
export const AUTO_APPLY_MIN = 0.03
/**
 * Track Run mode snaps the trace onto the oval AND measures the same lane
 * length every lap. Real files: Track Run laps vary 0.07-0.08%, GPS laps
 * 0.8-3% (a clean GPS day can sit within 1.1 m of the oval, so tightness
 * alone is not enough).
 */
export const SNAPPED_P50_M = 1.5
const SNAPPED_LAP_SPREAD = 0.003
/** One Track Run lap: within 0.25% of a lane length. */
const SNAPPED_LAP_EXACT = 0.0025
/** Consecutive exact laps that only a track-mode watch produces. */
const SNAPPED_RUN = 4
const ON_TRACK_M = 20
const SMOOTH = 7
/** Samples either side used to decide which way round the athlete is running. */
const DIR_WINDOW = 30
/** A Track Run watch measures exactly one lane per lap; this close counts as exact. */
const DEVICE_LAP_TOL = 0.01
const MIN_LAPS = 3
const SERIES_STEP_S = 5

export type TrackStatus = 'corrected' | 'within' | 'device' | 'not_track' | 'no_gps'

export type TrackSeries = { t: number[]; i: number[]; raw: number[]; off: number[]; laps: number[] }

export type TrackFix = {
  version: number
  status: TrackStatus
  lane: number
  /**
   * default = the athlete's usual lane (1 unless they picked one before);
   * athlete = picked for this run; watch = the athlete chose to keep the watch
   * distance; device = read off a Track Run watch.
   */
  laneSource: 'default' | 'athlete' | 'watch' | 'device'
  fit: Omit<StadiumFit, 'cx' | 'cy' | 'theta'> | null
  lapsOnTrack: number
  /** The watch's distance: whole activity and the part on the track. */
  rawTotalM: number
  rawOnTrackM: number
  /** Corrected whole-activity distance in `lane` (null unless a track was found). */
  correctedTotalM: number | null
  series: TrackSeries | null
}

export type TrackInput = {
  /** Elapsed seconds per sample. */
  time: number[]
  lat: (number | null)[]
  lng: (number | null)[]
  /** The watch's cumulative distance per sample (metres); GPS distance is used when absent. */
  distance: (number | null)[] | null
}

const empty = (status: TrackStatus, rawTotalM: number): TrackFix => ({
  version: TRACK_FIX_VERSION,
  status,
  lane: 1,
  laneSource: 'default',
  fit: null,
  lapsOnTrack: 0,
  rawTotalM,
  rawOnTrackM: 0,
  correctedTotalM: null,
  series: null,
})

function validFix(la: number | null | undefined, lo: number | null | undefined): boolean {
  return typeof la === 'number' && typeof lo === 'number' && Number.isFinite(la) && Number.isFinite(lo) && !(la === 0 && lo === 0)
}

/** A lane for this run, 'watch' to keep the watch distance, or null for the athlete's usual lane. */
export type LaneChoice = number | 'watch' | null

/** Analyse one run. Pure. */
export function buildTrackFix(input: TrackInput, opts: { lane?: LaneChoice; defaultLane?: number } = {}): TrackFix {
  const n = input.time.length
  // Watch distance, made monotone; GPS haversine when the stream is missing.
  const raw = new Array<number>(n).fill(0)
  const idx = input.lat.findIndex((la, i) => validFix(la, input.lng[i]))
  if (idx < 0) return empty('no_gps', lastNum(input.distance) ?? 0)
  const proj = projector(input.lat[idx]!, input.lng[idx]!)
  const xy: (XY | null)[] = input.lat.map((la, i) => (validFix(la, input.lng[i]) ? proj(la!, input.lng[i]!) : null))
  for (let i = 1; i < n; i++) {
    const d = input.distance?.[i]
    if (typeof d === 'number' && Number.isFinite(d)) raw[i] = Math.max(raw[i - 1]!, d)
    else {
      const a = xy[i - 1]
      const b = xy[i]
      raw[i] = raw[i - 1]! + (a && b ? Math.hypot(b[0] - a[0], b[1] - a[1]) : 0)
    }
  }
  const rawTotalM = raw[n - 1] ?? 0
  const pts = xy.filter((p): p is XY => p !== null)
  if (pts.length < 120) return empty('no_gps', rawTotalM)

  const fit = fitStadium(pts)
  if (!fit || fit.radiusM < 33 || fit.radiusM > 48 || fit.residualP50M > 6 || fit.residualP90M > 15) return empty('not_track', rawTotalM)

  const local = xy.map((p) => (p ? toStadium(fit, p) : null))
  const onRaw = local.map((p) => !!p && residualM(p, fit.radiusM) <= ON_TRACK_M)
  // Smooth: a sample is on the track when most of its ±7-sample neighbourhood is,
  // so a GPS excursion doesn't cut a lap in two.
  const on = onRaw.map((_, i) => {
    let c = 0
    let k = 0
    for (let j = Math.max(0, i - SMOOTH); j <= Math.min(n - 1, i + SMOOTH); j++, k++) if (onRaw[j]) c++
    return !!local[i] && c * 2 > k
  })

  // Signed lap progress per on-track run; its direction is the run's net direction.
  const off = new Array<number>(n).fill(0)
  const laps = new Array<number>(n).fill(0)
  let rawOnTrackM = 0
  let i = 0
  while (i < n) {
    if (i > 0) {
      off[i] = off[i - 1]!
      laps[i] = laps[i - 1]!
    }
    if (!on[i]) {
      if (i > 0) off[i] = off[i - 1]! + (raw[i]! - raw[i - 1]!)
      i++
      continue
    }
    let j = i
    while (j + 1 < n && on[j + 1]) j++
    // Segment i..j
    const steps: number[] = []
    for (let k = i + 1; k <= j; k++) {
      let d = lapFraction(local[k]!) - lapFraction(local[k - 1]!)
      if (d < -0.5) d += 1
      if (d > 0.5) d -= 1
      steps.push(d)
    }
    // Direction from a rolling ±DIR_WINDOW window, not the whole run: warm-ups
    // are often run the other way round, with no break in between.
    const prefix = [0]
    for (const d of steps) prefix.push(prefix.at(-1)! + d)
    const base = laps[i]!
    let signed = 0
    let peak = 0
    for (let k = i + 1; k <= j; k++) {
      const m = k - i - 1
      const lo = Math.max(0, m - DIR_WINDOW)
      const hi = Math.min(steps.length, m + DIR_WINDOW + 1)
      const dir = Math.sign(prefix[hi]! - prefix[lo]!) || 1
      signed += steps[m]! * dir
      peak = Math.max(peak, signed)
      off[k] = off[k - 1]!
      laps[k] = base + peak
      rawOnTrackM += raw[k]! - raw[k - 1]!
    }
    i = j + 1
  }

  const lapsOnTrack = laps[n - 1] ?? 0
  if (lapsOnTrack < MIN_LAPS) return { ...empty('not_track', rawTotalM), fit: publicFit(fit) }

  const series: TrackSeries = { t: [], i: [], raw: [], off: [], laps: [] }
  let lastT = -Infinity
  for (let k = 0; k < n; k++) {
    const t = input.time[k]!
    if (k === 0 || k === n - 1 || t - lastT >= SERIES_STEP_S || input.time[k + 1]! - t > SERIES_STEP_S) {
      series.t.push(t)
      series.i.push(k)
      series.raw.push(round1(raw[k]!))
      series.off.push(round1(off[k]!))
      series.laps.push(Math.round(laps[k]! * 10_000) / 10_000)
      lastT = t
    }
  }

  const base: TrackFix = {
    version: TRACK_FIX_VERSION,
    status: 'within',
    lane: 1,
    laneSource: 'default',
    fit: publicFit(fit),
    lapsOnTrack: Math.round(lapsOnTrack * 100) / 100,
    rawTotalM: round1(rawTotalM),
    rawOnTrackM: round1(rawOnTrackM),
    correctedTotalM: null,
    series,
  }
  // Track Run mode: trust the watch and read its lane back.
  const deviceLane = fit.residualP50M <= SNAPPED_P50_M ? snappedLane(lapLengths(series).laps) : null
  if (deviceLane !== null) {
    return { ...base, status: 'device', lane: deviceLane, laneSource: 'device', correctedTotalM: round1(rawTotalM) }
  }
  return withLane(base, opts.lane ?? null, opts.defaultLane)
}

/**
 * The lane a Track Run watch measured, or null when the laps look like GPS.
 * Track Run measures every lap at exactly its lane's length (0.07-0.08% lap
 * to lap on real files), also across lane changes (warm-up in lane 6, test in
 * lane 1). Wrist GPS laps vary 0.8-3%. So: all laps one length, or a run of
 * SNAPPED_RUN consecutive laps each within 0.25% of the same lane. Returns the
 * lane with the most such laps.
 */
export function snappedLane(laps: number[]): number | null {
  if (laps.length < 3) return null
  const med = quantileOf(laps, 0.5)
  const spread = quantileOf(laps.map((x) => Math.abs(x - med)), 0.5) / med
  if (spread <= SNAPPED_LAP_SPREAD) {
    const l = laneFromLapLength(med)
    return Math.abs(med / laneLengthM(l) - 1) <= DEVICE_LAP_TOL ? l : null
  }
  const exact = laps.map((x) => {
    const l = laneFromLapLength(x)
    return Math.abs(x / laneLengthM(l) - 1) <= SNAPPED_LAP_EXACT ? l : 0
  })
  const counts = new Map<number, number>()
  let found = false
  for (let k = 0; k < exact.length; k++) {
    const l = exact[k]!
    if (!l) continue
    counts.set(l, (counts.get(l) ?? 0) + 1)
    let run = 1
    while (run < SNAPPED_RUN && exact[k - run] === l) run++
    if (run >= SNAPPED_RUN) found = true
  }
  if (!found) return null
  return [...counts.entries()].sort((a, b) => b[1] - a[1])[0]![0]
}

/**
 * The watch's distance for each whole lap on the track: median and spread
 * (median absolute deviation ÷ median). Laps that span a long stop are skipped.
 */
export function lapLengths(s: TrackSeries): { median: number; spread: number; count: number; laps: number[] } {
  const per: number[] = []
  let from = -1
  for (let k = 0; k < s.t.length; k++) {
    if (from < 0) {
      if (s.laps[k]! >= 1) from = k
      continue
    }
    if (Math.floor(s.laps[k]!) > Math.floor(s.laps[from]!)) {
      const dl = s.laps[k]! - s.laps[from]!
      const dr = s.raw[k]! - s.raw[from]! - (s.off[k]! - s.off[from]!)
      if (s.t[k]! - s.t[from]! < 400 && dl > 0.5) per.push(dr / dl)
      from = k
    }
  }
  if (!per.length) return { median: 0, spread: Infinity, count: 0, laps: [] }
  const med = quantileOf(per, 0.5)
  return { median: med, spread: quantileOf(per.map((x) => Math.abs(x - med)), 0.5) / med, count: per.length, laps: per }
}

function quantileOf(v: number[], q: number): number {
  const s = [...v].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(s.length * q))]!
}

/**
 * Re-derive a fix for a lane choice. null = the athlete's usual lane
 * (`defaultLane`, else 1), applied only when the watch is off by at least 3%;
 * a number = picked for this run, always applied; 'watch' = keep the watch
 * distance. Fixes without a track (or from a Track Run watch) come back unchanged.
 */
export function withLane(fix: TrackFix, choice: LaneChoice, defaultLane = 1): TrackFix {
  if (!fix.series || fix.status === 'device' || fix.status === 'not_track' || fix.status === 'no_gps') return fix
  const clamp = (l: number) => Math.min(MAX_LANE, Math.max(1, Math.round(l)))
  const l = typeof choice === 'number' ? clamp(choice) : clamp(defaultLane)
  const last = fix.series.t.length - 1
  const corrected = fix.series.off[last]! + fix.series.laps[last]! * laneLengthM(l)
  const factor = fix.rawTotalM > 0 ? corrected / fix.rawTotalM : 1
  if (choice === 'watch') return { ...fix, lane: l, laneSource: 'watch', correctedTotalM: round1(corrected), status: 'within' }
  const chosen = typeof choice === 'number'
  return {
    ...fix,
    lane: l,
    laneSource: chosen ? 'athlete' : 'default',
    correctedTotalM: round1(corrected),
    status: chosen || Math.abs(factor - 1) >= AUTO_APPLY_MIN ? 'corrected' : 'within',
  }
}

export function isCorrected(fix: TrackFix | null | undefined): fix is TrackFix & { series: TrackSeries; correctedTotalM: number } {
  return !!fix && fix.status === 'corrected' && !!fix.series && fix.correctedTotalM !== null
}

function correctedSeries(fix: TrackFix & { series: TrackSeries }): number[] {
  const L = laneLengthM(fix.lane)
  return fix.series.off.map((o, k) => o + fix.series.laps[k]! * L)
}

/** Interpolate y at x over ascending xs (clamped at the ends). */
function interp(xs: number[], ys: number[], x: number): number {
  if (!xs.length) return 0
  if (x <= xs[0]!) return ys[0]!
  const last = xs.length - 1
  if (x >= xs[last]!) return ys[last]! + (x - xs[last]!) // past the end: 1:1
  let lo = 0
  let hi = last
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1
    if (xs[mid]! <= x) lo = mid
    else hi = mid
  }
  const span = xs[hi]! - xs[lo]!
  return span > 0 ? ys[lo]! + ((ys[hi]! - ys[lo]!) * (x - xs[lo]!)) / span : ys[hi]!
}

/** Corrected distance at a watch distance (metres). Identity without a correction. */
export function correctedAtRaw(fix: TrackFix | null | undefined, rawM: number): number {
  if (!isCorrected(fix)) return rawM
  return interp(fix.series.raw, correctedSeries(fix), rawM)
}

/** Corrected / watch distance between two elapsed times; null without a correction. */
export function ratioBetweenTimes(fix: TrackFix | null | undefined, t0: number, t1: number): number | null {
  if (!isCorrected(fix) || !(t1 > t0)) return null
  const c = correctedSeries(fix)
  const dr = interp(fix.series.t, fix.series.raw, t1) - interp(fix.series.t, fix.series.raw, t0)
  const dc = interp(fix.series.t, c, t1) - interp(fix.series.t, c, t0)
  return dr > 1 ? dc / dr : null
}

/** Corrected distance between two stream indices; null without a correction. */
export function correctedBetweenIndices(fix: TrackFix | null | undefined, i0: number, i1: number): number | null {
  if (!isCorrected(fix) || !(i1 > i0)) return null
  const c = correctedSeries(fix)
  const xs = fix.series.i
  return interp(xs, c, i1) - interp(xs, c, i0)
}

/** Map a whole watch-distance stream to corrected metres (monotone input). */
export function correctDistanceStream(fix: TrackFix | null | undefined, rawStream: number[]): number[] {
  if (!isCorrected(fix)) return rawStream
  return rawStream.map((d) => correctedAtRaw(fix, d))
}

/** Watch laps (consecutive distances) → corrected lap distances. */
export function correctLapDistances(fix: TrackFix | null | undefined, lapDistances: (number | null)[]): (number | null)[] {
  if (!isCorrected(fix)) return lapDistances
  let cum = 0
  return lapDistances.map((d) => {
    if (d === null || !Number.isFinite(d)) return d
    const a = correctedAtRaw(fix, cum)
    cum += d
    return Math.round(correctedAtRaw(fix, cum) - a)
  })
}

/**
 * Fastest time over each distance on the corrected distance, never across a
 * pause (a gap of more than 15 s in the series). For the threshold estimator,
 * in place of the curve intervals.icu built from the inflated GPS distance.
 */
export function correctedBestEfforts(fix: TrackFix | null | undefined, distancesM: number[]): { distanceM: number; timeSec: number }[] {
  if (!isCorrected(fix)) return []
  const t = fix.series.t
  const d = correctedSeries(fix)
  const out: { distanceM: number; timeSec: number }[] = []
  for (const D of distancesM) {
    let best = Infinity
    let lo = 0
    for (let hi = 1; hi < t.length; hi++) {
      if (t[hi]! - t[hi - 1]! > 15) {
        lo = hi
        continue
      }
      while (lo < hi && d[hi]! - d[lo + 1]! >= D) lo++
      if (d[hi]! - d[lo]! >= D) {
        // Interpolate the start inside [lo, lo+1] so the window is exactly D.
        const need = d[hi]! - D
        const seg = d[lo + 1]! - d[lo]!
        const ts = seg > 0 ? t[lo]! + ((t[lo + 1]! - t[lo]!) * (need - d[lo]!)) / seg : t[lo]!
        best = Math.min(best, t[hi]! - Math.max(t[lo]!, ts))
      }
    }
    if (Number.isFinite(best)) out.push({ distanceM: D, timeSec: Math.round(best) })
  }
  return out
}

/** The fields of a normalized activity a correction touches. */
export type DistanceFields = {
  distanceM: number | null
  movingTimeSec: number | null
  avgSpeed: number | null
  paceSecondsPerKm: number | null
  gradeAdjustedPaceSecondsPerKm: number | null
  /** Watch step length: derived from the same (inflated) speed, so it is corrected too. */
  stepLengthM?: number | null
  /** The watch's distance, kept when a correction replaces `distanceM`. */
  distanceDeviceM?: number | null
  trackCorrection?: TrackCorrection | null
}

type DeviceValues = Pick<DistanceFields, 'distanceM' | 'avgSpeed' | 'paceSecondsPerKm' | 'gradeAdjustedPaceSecondsPerKm' | 'stepLengthM'>

export type TrackCorrection = {
  lane: number
  laneSource: TrackFix['laneSource']
  /** corrected ÷ watch distance */
  factor: number
  /** The watch's own figures, restored exactly when the correction comes off. */
  device: DeviceValues
}

/**
 * Put a fix on (or take it off) a normalized activity. Idempotent: an earlier
 * correction is undone first (from the watch figures it kept), so a stored
 * payload can be patched in place.
 */
export function applyTrackFix<T extends DistanceFields>(a: T, fix: TrackFix | null | undefined): T {
  const out: T = { ...a }
  const prev = out.trackCorrection
  if (prev?.device) Object.assign(out, prev.device)
  out.trackCorrection = null
  out.distanceDeviceM = null
  if (!isCorrected(fix) || !out.distanceM || out.distanceM <= 0) return out
  const factor = fix.correctedTotalM / out.distanceM
  if (!(factor > 0.5 && factor < 1.5)) return out
  const device: DeviceValues = {
    distanceM: out.distanceM,
    avgSpeed: out.avgSpeed,
    paceSecondsPerKm: out.paceSecondsPerKm,
    gradeAdjustedPaceSecondsPerKm: out.gradeAdjustedPaceSecondsPerKm,
    ...(typeof out.stepLengthM === 'number' ? { stepLengthM: out.stepLengthM } : {}),
  }
  out.distanceDeviceM = out.distanceM
  out.distanceM = Math.round(fix.correctedTotalM)
  if (out.avgSpeed !== null) out.avgSpeed = out.avgSpeed * factor
  if (out.paceSecondsPerKm !== null) out.paceSecondsPerKm = Math.round(out.paceSecondsPerKm / factor)
  if (out.gradeAdjustedPaceSecondsPerKm !== null) out.gradeAdjustedPaceSecondsPerKm = Math.round(out.gradeAdjustedPaceSecondsPerKm / factor)
  if (typeof out.stepLengthM === 'number') out.stepLengthM = Math.round(out.stepLengthM * factor * 1000) / 1000
  out.trackCorrection = { lane: fix.lane, laneSource: fix.laneSource, factor: Math.round(factor * 10_000) / 10_000, device }
  return out
}

/** What the activity page shows about a track session (null when it wasn't on a track). */
export type TrackSessionSummary = {
  status: Exclude<TrackStatus, 'not_track' | 'no_gps'>
  lane: number
  laneSource: TrackFix['laneSource']
  laps: number
  watchM: number
  /** Distance in `lane` (also when the watch distance is kept, for comparison). */
  correctedM: number | null
}

export function trackSessionSummary(fix: TrackFix | null | undefined): TrackSessionSummary | null {
  if (!fix || fix.status === 'not_track' || fix.status === 'no_gps') return null
  return {
    status: fix.status,
    lane: fix.lane,
    laneSource: fix.laneSource,
    laps: fix.lapsOnTrack,
    watchM: Math.round(fix.rawTotalM),
    correctedM: fix.correctedTotalM !== null ? Math.round(fix.correctedTotalM) : null,
  }
}

function publicFit(f: StadiumFit): TrackFix['fit'] {
  return { radiusM: f.radiusM, residualP50M: round1(f.residualP50M), residualP90M: round1(f.residualP90M) }
}

function round1(v: number): number {
  return Math.round(v * 10) / 10
}

function lastNum(a: (number | null)[] | null): number | null {
  if (!a) return null
  for (let i = a.length - 1; i >= 0; i--) if (typeof a[i] === 'number' && Number.isFinite(a[i]!)) return a[i]!
  return null
}
