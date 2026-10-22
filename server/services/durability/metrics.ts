/**
 * Durability metrics — pure stream math (no I/O, no Date.now()).
 *
 * Everything runs on a 1 Hz grid of elapsed time built from the intervals.icu
 * streams. Short sample gaps (≤ MAX_GAP_SEC) are forward-filled; longer gaps
 * are "stopped" seconds (null) so auto-pause / café stops don't smear into the
 * averages or the rolling windows.
 *
 * "Moving" = pedalling (power > 0) for bikes with a power meter, or speed
 * > 1 m/s for runs. Coasting and stops are excluded from every average.
 *
 * Output = power (W) for the bike; grade-adjusted speed (m/s, Minetti cost
 * model) for the run when altitude + distance exist, raw speed otherwise.
 *
 * Bump DURABILITY_ALGORITHM_VERSION whenever a definition changes — cached
 * rows with an older version are recomputed lazily.
 */
import type {
  DurabilityFlag,
  DurabilityMetrics,
  DurabilityOutputKind,
  DurabilityRecord,
  DurabilitySegment,
  DurabilitySport,
  KjBucket,
} from './types'

export const DURABILITY_ALGORITHM_VERSION = 'dur-v1.0.0'

/** Sessions qualify for durability at these moving-time thresholds. */
export const MIN_DURATION_SEC: Record<DurabilitySport, number> = { bike: 90 * 60, run: 60 * 60 }

export const KJ_THRESHOLDS = [0, 1000, 2000, 3000] as const

const MAX_GAP_SEC = 5
const WARMUP_SEC = 10 * 60
const SMOOTH_SEC = 30
const MIN_MATCHED_SEC = 180
const HR_BAND_BPM = 4
const OUTPUT_BAND: Record<DurabilitySport, number> = { bike: 0.05, run: 0.04 }
const SEGMENTS = 10
const MIN_HR = 40

export type DurabilityStreams = {
  /** Seconds since start, monotonic. */
  time: number[]
  watts: (number | null)[] | null
  heartrate: (number | null)[] | null
  velocity: (number | null)[] | null
  distance: (number | null)[] | null
  altitude: (number | null)[] | null
  cadence: (number | null)[] | null
}

export type DurabilityContext = {
  sport: DurabilitySport
  isTrainer?: boolean
  isRace?: boolean
}

// ── Stream parsing ────────────────────────────────────────────────────────

function toNullableArray(val: unknown): (number | null)[] | null {
  if (!Array.isArray(val) || val.length < 5) return null
  const out = (val as unknown[]).map((v) => (typeof v === 'number' && Number.isFinite(v) ? v : null))
  return out.some((v) => v !== null) ? out : null
}

/**
 * intervals.icu `/activity/{id}/streams.json` → typed streams. Handles the
 * array-of-`{type, data}` shape it returns today plus the keyed-object shapes
 * older payloads used (mirrors server/api/activities/[id]/streams.get.ts).
 */
export function parseIntervalsStreams(raw: unknown): DurabilityStreams | null {
  let src: Record<string, unknown> = {}
  const fromArray = (arr: unknown[]) => {
    const o: Record<string, unknown> = {}
    for (const item of arr) {
      if (item && typeof item === 'object') {
        const s = item as Record<string, unknown>
        if (typeof s.type === 'string' && Array.isArray(s.data)) o[s.type] = s.data
      }
    }
    return o
  }
  if (Array.isArray(raw)) src = fromArray(raw)
  else if (raw && typeof raw === 'object') {
    const r = raw as Record<string, unknown>
    src = r
    for (const key of ['data', 'streams', 'activity_streams']) {
      if (Array.isArray(r[key])) {
        src = fromArray(r[key] as unknown[])
        break
      }
      if (r[key] && typeof r[key] === 'object') {
        src = r[key] as Record<string, unknown>
        break
      }
    }
  }

  const watts = toNullableArray(src.watts ?? src.power)
  const heartrate = toNullableArray(src.heartrate ?? src.hr ?? src.heart_rate)
  const velocity = toNullableArray(src.velocity_smooth ?? src.velocity ?? src.speed)
  const distance = toNullableArray(src.distance)
  const altitude = toNullableArray(src.altitude ?? src.fixed_altitude ?? src.elevation)
  const cadence = toNullableArray(src.cadence ?? src.cad)
  const timeRaw = toNullableArray(src.time ?? src.secs)
  const n = Math.max(
    timeRaw?.length ?? 0,
    watts?.length ?? 0,
    heartrate?.length ?? 0,
    velocity?.length ?? 0,
  )
  if (n < 5) return null
  const time: number[] = []
  let last = -1
  for (let i = 0; i < n; i++) {
    const t = timeRaw?.[i]
    const v = typeof t === 'number' && t > last ? t : last + 1
    time.push(v)
    last = v
  }
  return { time, watts, heartrate, velocity, distance, altitude, cadence }
}

// ── 1 Hz grid ─────────────────────────────────────────────────────────────

type Grid = {
  n: number
  /** null = stopped / no data at this second. */
  power: (number | null)[]
  hr: (number | null)[]
  speed: (number | null)[]
  dist: (number | null)[]
  alt: (number | null)[]
  cad: (number | null)[]
}

function buildGrid(s: DurabilityStreams): Grid {
  const t0 = s.time[0] ?? 0
  const n = Math.max(1, Math.floor((s.time[s.time.length - 1] ?? 0) - t0) + 1)
  const mk = () => new Array<number | null>(n).fill(null)
  const g: Grid = { n, power: mk(), hr: mk(), speed: mk(), dist: mk(), alt: mk(), cad: mk() }
  const len = s.time.length
  for (let i = 0; i < len; i++) {
    const start = Math.round(s.time[i]! - t0)
    const next = i + 1 < len ? Math.round(s.time[i + 1]! - t0) : start + 1
    const dt = next - start
    // A gap longer than MAX_GAP_SEC: only the sample's own second is filled,
    // the rest of the gap stays null (stopped).
    const end = dt <= MAX_GAP_SEC ? next : start + 1
    for (let k = start; k < end && k < n; k++) {
      g.power[k] = s.watts?.[i] ?? null
      g.hr[k] = s.heartrate?.[i] ?? null
      g.speed[k] = s.velocity?.[i] ?? null
      g.dist[k] = s.distance?.[i] ?? null
      g.alt[k] = s.altitude?.[i] ?? null
      g.cad[k] = s.cadence?.[i] ?? null
    }
  }
  return g
}

/** Centered/trailing rolling mean over non-null values. */
function rollingMean(arr: (number | null)[], win: number, centered = false): (number | null)[] {
  const n = arr.length
  const out = new Array<number | null>(n).fill(null)
  let sum = 0
  let cnt = 0
  const half = Math.floor(win / 2)
  // Window for index i: [i - win + 1, i] (trailing) or [i - half, i + win - half - 1] (centered).
  const lo = (i: number) => (centered ? i - half : i - win + 1)
  const hi = (i: number) => (centered ? i + win - half - 1 : i)
  let l = 0
  let h = -1
  for (let i = 0; i < n; i++) {
    const L = Math.max(0, lo(i))
    const H = Math.min(n - 1, hi(i))
    while (h < H) {
      h++
      const v = arr[h]
      if (v !== null && v !== undefined) {
        sum += v
        cnt++
      }
    }
    while (l < L) {
      const v = arr[l]
      if (v !== null && v !== undefined) {
        sum -= v
        cnt--
      }
      l++
    }
    out[i] = cnt > 0 ? sum / cnt : null
  }
  return out
}

/** Minetti et al. (2002) metabolic cost of running on a gradient, J·kg⁻¹·m⁻¹. */
export function minettiCost(grade: number): number {
  const i = grade
  return 155.4 * i ** 5 - 30.4 * i ** 4 - 43.3 * i ** 3 + 46.3 * i ** 2 + 19.5 * i + 3.6
}

/**
 * Speed multiplier that converts actual speed to flat-equivalent speed.
 * Grade is clamped to ±15% and the downhill benefit floored at 0.8 — raw
 * Minetti over-credits descents relative to real (eccentric-limited) running.
 */
export function gradeFactor(grade: number): number {
  const g = Math.max(-0.15, Math.min(0.15, grade))
  return Math.max(0.8, minettiCost(g) / 3.6)
}

function computeGrade(g: Grid): (number | null)[] | null {
  if (!g.alt.some((v) => v !== null)) return null
  // Distance: prefer the stream, else integrate speed.
  let dist = g.dist
  if (!dist.some((v) => v !== null)) {
    dist = new Array<number | null>(g.n).fill(null)
    let acc = 0
    for (let i = 0; i < g.n; i++) {
      acc += g.speed[i] ?? 0
      dist[i] = acc
    }
  }
  const altS = rollingMean(g.alt, 30, true)
  const out = new Array<number | null>(g.n).fill(null)
  const W = 10
  for (let i = 0; i < g.n; i++) {
    const a = Math.max(0, i - W)
    const b = Math.min(g.n - 1, i + W)
    const da = dist[a]
    const db = dist[b]
    const aa = altS[a]
    const ab = altS[b]
    if (da == null || db == null || aa == null || ab == null) continue
    const dd = db - da
    out[i] = dd >= 15 ? (ab - aa) / dd : 0
  }
  return out
}

// ── Helpers ───────────────────────────────────────────────────────────────

function mean(xs: number[]): number | null {
  if (xs.length === 0) return null
  let s = 0
  for (const x of xs) s += x
  return s / xs.length
}

export function median(xs: number[]): number | null {
  if (xs.length === 0) return null
  const a = [...xs].sort((x, y) => x - y)
  const m = Math.floor(a.length / 2)
  return a.length % 2 ? a[m]! : (a[m - 1]! + a[m]!) / 2
}

const r1 = (v: number) => Math.round(v * 10) / 10
const r2 = (v: number) => Math.round(v * 100) / 100
const r3 = (v: number) => Math.round(v * 1000) / 1000
const r5 = (v: number) => Number(v.toPrecision(5))

/** Best rolling `win`-second mean of `vals` among windows starting at index ≥ `minStart`. */
function bestWindow(prefix: Float64Array, win: number, minStart: number): number | null {
  const n = prefix.length - 1
  if (minStart + win > n) return null
  let best = -Infinity
  for (let s = minStart; s + win <= n; s++) {
    const v = prefix[s + win]! - prefix[s]!
    if (v > best) best = v
  }
  return best / win
}

// ── Main ──────────────────────────────────────────────────────────────────

export function computeDurability(streams: DurabilityStreams, ctx: DurabilityContext): DurabilityRecord {
  const { sport } = ctx
  const g = buildGrid(streams)
  const hasPower = g.power.filter((p) => p !== null && p > 0).length > g.n * 0.3
  const hasHr = g.hr.filter((h) => h !== null && h > MIN_HR).length > 300
  if (!hasHr) return { status: 'unavailable', reason: 'no_hr' }

  // Output stream + moving mask.
  let outputKind: DurabilityOutputKind
  const output = new Array<number | null>(g.n).fill(null)
  const moving = new Array<boolean>(g.n).fill(false)
  const flags: DurabilityFlag[] = []
  if (ctx.isTrainer) flags.push('trainer')
  if (ctx.isRace) flags.push('race')

  if (sport === 'bike') {
    if (!hasPower) return { status: 'unavailable', reason: 'no_output' }
    outputKind = 'power'
    for (let i = 0; i < g.n; i++) {
      const p = g.power[i]
      if (p !== null && p !== undefined && p > 0) {
        moving[i] = true
        output[i] = p
      }
    }
  } else {
    if (!g.speed.some((v) => v !== null && v > 1)) return { status: 'unavailable', reason: 'no_output' }
    const grade = ctx.isTrainer ? null : computeGrade(g)
    outputKind = grade ? 'gap' : 'speed'
    if (!grade) flags.push('no_altitude')
    for (let i = 0; i < g.n; i++) {
      const v = g.speed[i]
      if (v !== null && v !== undefined && v > 1) {
        moving[i] = true
        output[i] = grade ? v * gradeFactor(grade[i] ?? 0) : v
      }
    }
  }

  const movingIdx: number[] = []
  for (let i = 0; i < g.n; i++) if (moving[i]) movingIdx.push(i)
  const N = movingIdx.length
  if (N < MIN_DURATION_SEC[sport] * 0.6) return { status: 'unavailable', reason: 'too_short' }

  const warmup = Math.min(WARMUP_SEC, Math.floor(N * 0.15))
  const post = movingIdx.slice(warmup)
  const P = post.length

  // 30 s smoothed output + HR for matched comparisons (HR lags output).
  const out30 = rollingMean(output, SMOOTH_SEC)
  const hr30 = rollingMean(
    g.hr.map((h) => (h !== null && h > MIN_HR ? h : null)),
    SMOOTH_SEC,
  )
  const validHr = (i: number) => {
    const h = g.hr[i]
    return h !== null && h !== undefined && h > MIN_HR
  }

  let hrCount = 0
  let hrSum = 0
  let outSum = 0
  for (const i of movingIdx) {
    outSum += output[i]!
    if (validHr(i)) {
      hrCount++
      hrSum += g.hr[i]!
    }
  }
  const hrCoverage = N > 0 ? hrCount / N : 0
  if (hrCoverage < 0.8) flags.push('hr_gaps')

  // (1) Decoupling — EF over post-warm-up halves.
  const efOf = (idx: number[]) => {
    let o = 0
    let h = 0
    let c = 0
    for (const i of idx) {
      if (!validHr(i)) continue
      o += output[i]!
      h += g.hr[i]!
      c++
    }
    return c >= 60 && h > 0 ? o / c / (h / c) : null
  }
  const half = Math.floor(P / 2)
  const ef1 = efOf(post.slice(0, half))
  const ef2 = efOf(post.slice(half))
  const decouplingPct = ef1 && ef2 ? ((ef1 - ef2) / ef1) * 100 : null

  // Early / late windows by moving-time position (warm-up excluded):
  // early = [warm-up, min(60 min, N/3)), late = final third.
  const earlyEnd = Math.max(warmup + 1, Math.min(3600, Math.floor(N / 3)))
  const early = movingIdx.slice(warmup, earlyEnd)
  const late = movingIdx.slice(Math.floor((2 * N) / 3))

  // (2) Output fade at matched HR.
  let fadeAtMatchedHr: DurabilityMetrics['fadeAtMatchedHr'] = null
  const earlyHrs = early.map((i) => hr30[i]).filter((v): v is number => v !== null)
  const hrRef = median(earlyHrs)
  if (hrRef !== null) {
    const inBand = (idx: number[]) =>
      idx
        .filter((i) => hr30[i] !== null && Math.abs(hr30[i]! - hrRef) <= HR_BAND_BPM && out30[i] !== null)
        .map((i) => out30[i]!)
    const e = inBand(early)
    const l = inBand(late)
    if (e.length >= MIN_MATCHED_SEC && l.length >= MIN_MATCHED_SEC) {
      const eo = mean(e)!
      const lo = mean(l)!
      fadeAtMatchedHr = {
        hrRef: Math.round(hrRef),
        earlyOutput: r3(eo),
        lateOutput: r3(lo),
        pct: r1((lo / eo - 1) * 100),
      }
    }
  }

  // (3) HR drift at matched output.
  let hrDriftAtMatchedOutput: DurabilityMetrics['hrDriftAtMatchedOutput'] = null
  const earlyOuts = early.map((i) => out30[i] ?? null).filter((v): v is number => v !== null && v > 0)
  const outRef = median(earlyOuts)
  if (outRef !== null && outRef > 0) {
    const band = outRef * OUTPUT_BAND[sport]
    const inBand = (idx: number[]) =>
      idx
        .filter((i) => out30[i] !== null && Math.abs(out30[i]! - outRef) <= band && hr30[i] !== null)
        .map((i) => hr30[i]!)
    const e = inBand(early)
    const l = inBand(late)
    if (e.length >= MIN_MATCHED_SEC && l.length >= MIN_MATCHED_SEC) {
      const eh = mean(e)!
      const lh = mean(l)!
      hrDriftAtMatchedOutput = {
        outputRef: r3(outRef),
        earlyHr: r1(eh),
        lateHr: r1(lh),
        bpm: r1(lh - eh),
        pct: r1((lh / eh - 1) * 100),
      }
    }
  }
  if (!fadeAtMatchedHr || !hrDriftAtMatchedOutput) flags.push('short_late_window')

  // (4) Durability index — final 25% ÷ first 25% of post-warm-up moving time.
  const q = Math.floor(P / 4)
  const q1 = post.slice(0, q)
  const q4 = post.slice(P - q)
  let durabilityIndex: DurabilityMetrics['durabilityIndex'] = null
  let variabilityIndex: number | null = null
  if (q >= 300) {
    let first: number | null
    let last: number | null
    if (sport === 'bike') {
      // NP: 30 s rolling power (coasting counted as 0, stops break nothing
      // but contribute no samples), evaluated on pedalling seconds only.
      const p30 = rollingMean(
        g.power.map((p) => (p === null ? null : Math.max(0, p))),
        SMOOTH_SEC,
      )
      const np = (idx: number[]) => {
        const xs = idx.map((i) => p30[i]).filter((v): v is number => v !== null)
        if (xs.length === 0) return null
        let s = 0
        for (const x of xs) s += x ** 4
        return (s / xs.length) ** 0.25
      }
      first = np(q1)
      last = np(q4)
      const npAll = np(movingIdx)
      const avg = outSum / N
      variabilityIndex = npAll && avg > 0 ? r2(npAll / avg) : null
    } else {
      first = mean(q1.map((i) => output[i]!))
      last = mean(q4.map((i) => output[i]!))
      // Coefficient of variation of 30 s output as a steadiness proxy.
      const xs = movingIdx.map((i) => out30[i]).filter((v): v is number => v !== null)
      const m = mean(xs)
      if (m && xs.length > 1) {
        const sd = Math.sqrt(xs.reduce((s, x) => s + (x - m) ** 2, 0) / xs.length)
        variabilityIndex = r2(1 + sd / m)
      }
    }
    if (first && last) durabilityIndex = { first: r3(first), last: r3(last), ratio: r3(last / first) }
  }
  if (variabilityIndex !== null && variabilityIndex > (sport === 'bike' ? 1.1 : 1.15)) flags.push('intervals')

  // (6) Cadence fade (run). intervals.icu often reports single-leg cadence.
  let cadenceFade: DurabilityMetrics['cadenceFade'] = null
  if (sport === 'run' && q >= 300) {
    const cads = (idx: number[]) => idx.map((i) => g.cad[i] ?? null).filter((v): v is number => v !== null && v > 0)
    const med = median(cads(post)) ?? 0
    const k = med > 0 && med < 120 ? 2 : 1
    const c1 = mean(cads(q1))
    const c4 = mean(cads(q4))
    if (c1 && c4) cadenceFade = { first: r1(c1 * k), last: r1(c4 * k), pct: r1((c4 / c1 - 1) * 100) }
  }

  // (5) kJ-bucketed best 5/20-min power.
  let kj: KjBucket[] | null = null
  let totalKj: number | null = null
  if (hasPower) {
    const prefix = new Float64Array(g.n + 1)
    for (let i = 0; i < g.n; i++) prefix[i + 1] = prefix[i]! + Math.max(0, g.power[i] ?? 0)
    totalKj = Math.round(prefix[g.n]! / 1000)
    if (sport === 'bike') {
      kj = KJ_THRESHOLDS.map((threshold) => {
        // First second at which cumulative work reached the threshold.
        let start = 0
        if (threshold > 0) {
          start = -1
          for (let i = 0; i <= g.n; i++) {
            if (prefix[i]! >= threshold * 1000) {
              start = i
              break
            }
          }
        }
        if (start < 0) return { kj: threshold, best5: null, best20: null }
        const b5 = bestWindow(prefix, 300, start)
        const b20 = bestWindow(prefix, 1200, start)
        return {
          kj: threshold,
          best5: b5 === null ? null : Math.round(b5),
          best20: b20 === null ? null : Math.round(b20),
        }
      })
    }
  }

  // Sparkline segments.
  const segments: DurabilitySegment[] = []
  const segLen = Math.floor(P / SEGMENTS)
  let efBase: number | null = null
  let outBase: number | null = null
  for (let s = 0; s < SEGMENTS && segLen > 0; s++) {
    const idx = post.slice(s * segLen, s === SEGMENTS - 1 ? P : (s + 1) * segLen)
    const ef = efOf(idx)
    const o = mean(idx.map((i) => output[i]!))
    const hrs = idx.filter(validHr).map((i) => g.hr[i]!)
    if (s === 0) {
      efBase = ef
      outBase = o
    }
    segments.push({
      ef: ef && efBase ? r1((ef / efBase) * 100) : null,
      out: o && outBase ? r1((o / outBase) * 100) : null,
      hr: hrs.length ? Math.round(mean(hrs)!) : null,
    })
  }

  const elapsedSec = g.n
  let stopped = 0
  for (let i = 0; i < g.n; i++) if (g.hr[i] === null && g.speed[i] === null && g.power[i] === null) stopped++

  return {
    status: 'ok',
    sport,
    outputKind,
    movingSec: N,
    elapsedSec,
    warmupSec: warmup,
    stoppedSec: stopped,
    totalKj,
    avgHr: hrCount ? r1(hrSum / hrCount) : null,
    avgOutput: N ? r3(outSum / N) : null,
    decouplingPct: decouplingPct === null ? null : r1(decouplingPct),
    ef1: ef1 === null ? null : r5(ef1),
    ef2: ef2 === null ? null : r5(ef2),
    fadeAtMatchedHr,
    hrDriftAtMatchedOutput,
    durabilityIndex,
    cadenceFade,
    kj,
    segments,
    variabilityIndex,
    hrCoverage: r2(hrCoverage),
    flags,
  }
}
