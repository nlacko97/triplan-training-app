import { effectiveDistanceKey, segmentProfile } from './course'
import { airDensity, normalizedPower, powerForSpeed, speedForPower, type BikePhysics } from './physics'
import type {
  BikeResult,
  BikeSegmentResult,
  CourseProfile,
  FuelHour,
  FuelPlan,
  PacingSection,
  Prediction,
  PredictorInputs,
  RaceDistanceKey,
  RunKmResult,
  RunResult,
  ScenarioKey,
  SensitivityItem,
  SwimResult,
} from './types'

/**
 * Race predictor — pure model. No I/O; `service.ts` resolves inputs from the
 * DB and calls `predictRace`.
 *
 * Calibration notes (Zell am See 70.3, 2026-08-30, FTP 237, run thr 5:17/km
 * at race time, CTL 89, 1004 m bike gain):
 *   - Bike IF: base 0.78 + CTL adj → 0.80 NP-IF ≈ the 193 W NP he rode.
 *   - CdA blend: aero 0.22 on flats, +0.07 upright on climbs/slow sections
 *     reproduces his measured whole-ride 0.259.
 *   - Run fraction 0.89 is a population default; the per-athlete calibration
 *     factor (service.ts, from back-tests) absorbs his under-rated threshold.
 */

type Key = Exclude<RaceDistanceKey, 'custom'>

export const BIKE_IF: Record<Key, { base: number; min: number; max: number; refCtl: number; fade: number }> = {
  sprint: { base: 0.9, min: 0.85, max: 0.97, refCtl: 50, fade: 0 },
  olympic: { base: 0.86, min: 0.8, max: 0.92, refCtl: 60, fade: 0.01 },
  '70.3': { base: 0.78, min: 0.75, max: 0.82, refCtl: 75, fade: 0.03 },
  ironman: { base: 0.7, min: 0.65, max: 0.75, refCtl: 95, fade: 0.06 },
}

/** Off-the-bike run speed as a fraction of threshold speed, and late-race fade. */
export const RUN_MODEL: Record<Key, { fraction: number; fade: number; refCtl: number }> = {
  sprint: { fraction: 0.97, fade: 0.01, refCtl: 50 },
  olympic: { fraction: 0.93, fade: 0.02, refCtl: 60 },
  '70.3': { fraction: 0.89, fade: 0.04, refCtl: 75 },
  ironman: { fraction: 0.85, fade: 0.08, refCtl: 95 },
}

/** Race swim pace vs CSS: distance offset, s/100m. */
export const SWIM_OFFSET: Record<Key, number> = { sprint: 0, olympic: 1, '70.3': 3, ironman: 5 }
export const WETSUIT_GAIN_SEC = 7

export const DEFAULT_TRANSITIONS: Record<Key, { t1: number; t2: number }> = {
  sprint: { t1: 120, t2: 90 },
  olympic: { t1: 180, t2: 120 },
  '70.3': { t1: 300, t2: 210 },
  ironman: { t1: 420, t2: 300 },
}

export const BIKE_SEGMENT_M = 200
const MAX_DESCENT_KMH = 72
const AERO_MIN_KMH = 27
const CLIMB_UPRIGHT_GRADE = 2

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v))

/** Durability (0–1, 1 = no fade; ~0.9 typical) → fade multiplier. */
export function durabilityFadeMultiplier(durability: number | null): number {
  if (durability === null || !Number.isFinite(durability)) return 1
  return clamp(1 + (0.9 - durability) * 4, 0.4, 2)
}

/** NP-based bike intensity factor for the race distance, adjusted by CTL + durability. */
export function targetBikeIf(distance: RaceDistanceKey, bikeM: number, ctl: number, durability: number | null): number {
  const m = BIKE_IF[effectiveDistanceKey(distance, bikeM)]
  const ctlAdj = clamp((ctl - m.refCtl) * 0.0015, -0.04, 0.03)
  const durAdj = durability === null ? 0 : clamp((durability - 0.9) * 0.2, -0.03, 0.02)
  return clamp(m.base + ctlAdj + durAdj, m.min, m.max)
}

/**
 * Power multiplier by gradient: +climbBoost (full at ≥4 %) on climbs, flat 1.0
 * on rolling ground, easing to zero (coast/tuck) by −4 %.
 */
export function gradePowerFactor(gradePct: number, climbBoost: number): number {
  if (gradePct >= 1) return 1 + climbBoost * Math.min(1, (gradePct - 1) / 3)
  if (gradePct > -1) return 1
  return Math.max(0, 1 - (-gradePct - 1) / 3)
}

/** Grade-adjusted run pace multiplier (Strava-GAP-like, linearised). */
export function runGradeFactor(gradePct: number): number {
  const g = clamp(gradePct, -8, 15)
  return g >= 0 ? 1 + 0.033 * g : 1 + 0.018 * g
}

/** Heat costs ~0.3 %/°C of run pace above 20 °C. */
export function runHeatFactor(temperatureC: number): number {
  return 1 + 0.003 * Math.max(0, temperatureC - 20)
}

type BikeSimOpts = {
  ftp: number
  cda: number
  uprightCdaDelta: number
  crr: number
  massKg: number
  rho: number
  spinoutKmh: number
  climbBoost: number
  fadePct: number
}

function simulateBike(segments: ReturnType<typeof segmentProfile>, basePower: number, o: BikeSimOpts) {
  const total = segments.length ? segments[segments.length - 1]!.endM : 0
  const out: BikeSegmentResult[] = []
  let cum = 0
  const phys = (cda: number): BikePhysics => ({ massKg: o.massKg, cda, crr: o.crr, rho: o.rho })
  for (const s of segments) {
    const mid = (s.startM + s.endM) / 2
    const fade = 1 - o.fadePct * (total > 0 ? mid / total : 0)
    let p = basePower * gradePowerFactor(s.gradePct, o.climbBoost) * fade
    // Position: aero on the flats, upright on climbs and slow sections, a
    // half-tuck on descents.
    let cda = o.cda
    let v = speedForPower(p, s.gradePct, phys(cda))
    if (s.gradePct >= CLIMB_UPRIGHT_GRADE || v * 3.6 < AERO_MIN_KMH) {
      cda = o.cda + o.uprightCdaDelta
      v = speedForPower(p, s.gradePct, phys(cda))
    } else if (s.gradePct <= -CLIMB_UPRIGHT_GRADE) {
      cda = o.cda + o.uprightCdaDelta / 2
      v = speedForPower(p, s.gradePct, phys(cda))
    }
    // Spin-out: above the gearing limit the rider can only pedal enough to
    // hold it (or coasts if gravity alone is faster).
    const spin = o.spinoutKmh / 3.6
    if (v > spin) {
      p = Math.max(0, Math.min(p, powerForSpeed(spin, s.gradePct, phys(cda))))
      v = Math.max(speedForPower(p, s.gradePct, phys(cda)), spin)
    }
    v = Math.min(v, MAX_DESCENT_KMH / 3.6)
    const t = s.lengthM / Math.max(0.5, v)
    cum += t
    out.push({ ...s, powerW: p, speedKmh: v * 3.6, timeSec: t, cda, cumTimeSec: cum })
  }
  return out
}

/** Merge per-segment results into ≤ maxSections steady stretches (chart + device push). */
export function buildSections<T extends { startM: number; endM: number; gradePct: number; timeSec: number }>(
  segs: T[],
  targetOf: (s: T) => number,
  opts: { minLengthM: number; maxSections: number },
): PacingSection[] {
  const kindOf = (g: number): PacingSection['kind'] => (g >= 2 ? 'climb' : g <= -2 ? 'descent' : 'flat')
  type Acc = { kind: PacingSection['kind']; startM: number; endM: number; time: number; tw: number; gw: number }
  let runs: Acc[] = []
  for (const s of segs) {
    const k = kindOf(s.gradePct)
    const last = runs[runs.length - 1]
    const len = s.endM - s.startM
    if (last && last.kind === k) {
      last.endM = s.endM
      last.time += s.timeSec
      last.tw += targetOf(s) * s.timeSec
      last.gw += s.gradePct * len
    } else {
      runs.push({ kind: k, startM: s.startM, endM: s.endM, time: s.timeSec, tw: targetOf(s) * s.timeSec, gw: s.gradePct * len })
    }
  }
  const mergeInto = (a: Acc, b: Acc): Acc => ({
    kind: a.endM - a.startM >= b.endM - b.startM ? a.kind : b.kind,
    startM: a.startM,
    endM: b.endM,
    time: a.time + b.time,
    tw: a.tw + b.tw,
    gw: a.gw + b.gw,
  })
  // Absorb short stretches into the neighbour, then cap the count.
  const absorb = (minLen: number) => {
    let changed = true
    while (changed && runs.length > 1) {
      changed = false
      let idx = -1
      let shortest = Infinity
      runs.forEach((r, i) => {
        const len = r.endM - r.startM
        if (len < minLen && len < shortest) {
          shortest = len
          idx = i
        }
      })
      if (idx >= 0) {
        const j = idx === 0 ? 1 : idx === runs.length - 1 ? idx - 1 : (runs[idx - 1]!.endM - runs[idx - 1]!.startM) <= (runs[idx + 1]!.endM - runs[idx + 1]!.startM) ? idx - 1 : idx + 1
        const [a, b] = j < idx ? [runs[j]!, runs[idx]!] : [runs[idx]!, runs[j]!]
        const merged = mergeInto(a, b)
        runs.splice(Math.min(idx, j), 2, merged)
        changed = true
      }
    }
  }
  absorb(opts.minLengthM)
  let minLen = opts.minLengthM
  while (runs.length > opts.maxSections) {
    minLen *= 1.25
    absorb(minLen)
  }
  // Coalesce neighbours that ended up with the same kind.
  const merged: Acc[] = []
  for (const r of runs) {
    const last = merged[merged.length - 1]
    if (last && last.kind === r.kind) merged[merged.length - 1] = mergeInto(last, r)
    else merged.push(r)
  }
  runs = merged
  return runs.map((r) => ({
    kind: r.kind,
    startM: r.startM,
    endM: r.endM,
    gradePct: r.endM > r.startM ? r.gw / (r.endM - r.startM) : 0,
    timeSec: r.time,
    target: r.time > 0 ? r.tw / r.time : 0,
  }))
}

/**
 * Bike leg: solve the flat-road base power so the course NP equals the target
 * IF × FTP, then integrate time over the course.
 */
export function predictBike(course: CourseProfile, inp: PredictorInputs, ifOverride?: number): BikeResult {
  const key = effectiveDistanceKey(inp.distance, inp.bikeM, inp.runM)
  const targetIf = ifOverride ?? inp.bikeIf ?? targetBikeIf(inp.distance, inp.bikeM, inp.ctl, inp.durabilityIndex)
  const targetNp = targetIf * inp.ftpWatts
  const segments = segmentProfile(course, BIKE_SEGMENT_M, inp.bikeM)
  const opts: BikeSimOpts = {
    ftp: inp.ftpWatts,
    cda: inp.cda,
    uprightCdaDelta: inp.uprightCdaDelta,
    crr: inp.crr,
    massKg: inp.riderMassKg + inp.bikeMassKg + 1.5,
    rho: airDensity(inp.altitudeM, inp.temperatureC),
    spinoutKmh: inp.spinoutKmh,
    climbBoost: inp.climbBoost,
    fadePct: BIKE_IF[key].fade * durabilityFadeMultiplier(inp.durabilityIndex),
  }
  let lo = 0.2 * inp.ftpWatts
  let hi = 1.4 * inp.ftpWatts
  let segs = simulateBike(segments, targetNp, opts)
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2
    segs = simulateBike(segments, mid, opts)
    const np = normalizedPower(segs)
    if (np > targetNp) hi = mid
    else lo = mid
  }
  const basePower = (lo + hi) / 2
  segs = simulateBike(segments, basePower, opts)
  const cal = inp.calibration.bike
  if (cal !== 1) {
    let cum = 0
    segs = segs.map((s) => {
      const t = s.timeSec * cal
      cum += t
      return { ...s, timeSec: t, speedKmh: s.speedKmh / cal, cumTimeSec: cum }
    })
  }
  const time = segs.reduce((a, s) => a + s.timeSec, 0)
  const avg = time > 0 ? segs.reduce((a, s) => a + s.powerW * s.timeSec, 0) / time : 0
  const np = normalizedPower(segs)
  const ifv = inp.ftpWatts > 0 ? np / inp.ftpWatts : 0
  return {
    timeSec: time,
    avgPowerW: avg,
    normalizedPowerW: np,
    intensityFactor: ifv,
    tss: (time / 3600) * ifv * ifv * 100,
    avgSpeedKmh: time > 0 ? (inp.bikeM / time) * 3.6 : 0,
    basePowerW: basePower,
    segments: segs,
    sections: buildSections(segs, (s) => s.powerW, { minLengthM: 1500, maxSections: 40 }),
  }
}

export function predictRun(
  course: CourseProfile,
  inp: PredictorInputs,
  adj: { fractionDelta?: number; fadeMultiplier?: number; bikeIf?: number } = {},
): RunResult {
  const key = effectiveDistanceKey(inp.distance, inp.bikeM, inp.runM)
  const m = RUN_MODEL[key]
  const ctlAdj = clamp((inp.ctl - m.refCtl) * 0.001, -0.03, 0.02)
  // Overcooking the bike beyond the distance's band costs the run.
  const overcook = adj.bikeIf !== undefined ? Math.max(0, adj.bikeIf - BIKE_IF[key].max) : 0
  const fraction = clamp(m.fraction + ctlAdj + (adj.fractionDelta ?? 0) - overcook, 0.6, 1.02)
  const fade = m.fade * durabilityFadeMultiplier(inp.durabilityIndex) * (adj.fadeMultiplier ?? 1)
  const base = (inp.runThresholdSecPerKm / fraction) * runHeatFactor(inp.temperatureC) * inp.calibration.run
  const segs = segmentProfile(course, 1000, inp.runM)
  const kms: RunKmResult[] = []
  let cum = 0
  segs.forEach((s, i) => {
    const mid = (s.startM + s.endM) / 2
    const pace = base * (1 + fade * (inp.runM > 0 ? mid / inp.runM : 0)) * runGradeFactor(s.gradePct)
    const t = (pace * s.lengthM) / 1000
    cum += t
    kms.push({
      km: i + 1,
      startM: s.startM,
      lengthM: s.lengthM,
      gradePct: s.gradePct,
      paceSecPerKm: pace,
      timeSec: t,
      cumTimeSec: cum,
      eleStartM: s.eleStartM,
      eleEndM: s.eleEndM,
    })
  })
  return {
    timeSec: cum,
    avgPaceSecPerKm: inp.runM > 0 ? (cum / inp.runM) * 1000 : 0,
    basePaceSecPerKm: base,
    fraction,
    fadePct: fade,
    kms,
  }
}

export function predictSwim(inp: PredictorInputs, deltaSec = 0): SwimResult {
  const key = effectiveDistanceKey(inp.distance, inp.bikeM, inp.runM)
  const pace =
    (inp.cssSecPer100m + SWIM_OFFSET[key] + inp.openWaterPenaltySec - (inp.wetsuit ? WETSUIT_GAIN_SEC : 0) + deltaSec) *
    inp.calibration.swim
  return { timeSec: (inp.swimM / 100) * pace, paceSecPer100m: pace }
}

const SCENARIO: Record<ScenarioKey, { ifDelta: number; fractionDelta: number; fade: number; swim: number; trans: number }> = {
  optimistic: { ifDelta: 0.015, fractionDelta: 0.02, fade: 0.6, swim: -2, trans: 0.85 },
  likely: { ifDelta: 0, fractionDelta: 0, fade: 1, swim: 0, trans: 1 },
  conservative: { ifDelta: -0.025, fractionDelta: -0.03, fade: 1.6, swim: 4, trans: 1.25 },
}

export function predictRace(
  inp: PredictorInputs,
  courses: { bike: CourseProfile; run: CourseProfile },
  scenario: ScenarioKey = 'likely',
): Prediction {
  const sc = SCENARIO[scenario]
  const key = effectiveDistanceKey(inp.distance, inp.bikeM, inp.runM)
  const baseIf = inp.bikeIf ?? targetBikeIf(inp.distance, inp.bikeM, inp.ctl, inp.durabilityIndex)
  // A pinned IF is a plan, not a guess — scenarios vary it less.
  const ifv = clamp(baseIf + sc.ifDelta * (inp.bikeIf ? 0.5 : 1), 0.5, 1.05)
  const bikeInputs = { ...inp }
  const bike = inp.bikeM > 0 ? predictBike(courses.bike, bikeInputs, ifv) : emptyBike()
  const run =
    inp.runM > 0
      ? predictRun(courses.run, inp, { fractionDelta: sc.fractionDelta, fadeMultiplier: sc.fade, bikeIf: ifv })
      : { timeSec: 0, avgPaceSecPerKm: 0, basePaceSecPerKm: 0, fraction: 0, fadePct: 0, kms: [] }
  const swim = inp.swimM > 0 ? predictSwim(inp, sc.swim) : { timeSec: 0, paceSecPer100m: 0 }
  void key
  // Transitions only exist between legs: no T1 without swim and bike, no T2 without bike and run.
  const t1 = inp.swimM > 0 && inp.bikeM > 0 ? inp.t1Sec * sc.trans : 0
  const t2 = inp.bikeM > 0 && inp.runM > 0 ? inp.t2Sec * sc.trans : 0
  return {
    swim,
    t1Sec: t1,
    bike,
    t2Sec: t2,
    run,
    totalSec: swim.timeSec + t1 + bike.timeSec + t2 + run.timeSec,
  }
}

function emptyBike(): BikeResult {
  return {
    timeSec: 0,
    avgPowerW: 0,
    normalizedPowerW: 0,
    intensityFactor: 0,
    tss: 0,
    avgSpeedKmh: 0,
    basePowerW: 0,
    segments: [],
    sections: [],
  }
}

/* ───────────────────────── fuelling ───────────────────────── */

/** Whole-body sweat rate estimate, L/h, by discipline and air temperature. */
export function estimateSweatRate(temperatureC: number, massKg: number, leg: 'bike' | 'run'): number {
  const bike = (0.45 + 0.035 * Math.max(0, temperatureC - 10)) * (massKg / 70)
  return leg === 'run' ? bike * 1.25 : bike
}

/** Share of sweat sodium replaced — modest by design (cramping is pacing, not salt). */
export const SODIUM_REPLACE_FRACTION = 0.7

export function buildFuelPlan(pred: Prediction, inp: PredictorInputs): FuelPlan {
  const tSwimEnd = pred.swim.timeSec
  const tBikeStart = tSwimEnd + pred.t1Sec
  const tBikeEnd = tBikeStart + pred.bike.timeSec
  const tRunStart = tBikeEnd + pred.t2Sec
  const tEnd = pred.totalSec
  const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0))

  const sweat = {
    bike: inp.sweatRateLPerHour ?? estimateSweatRate(inp.temperatureC, inp.riderMassKg, 'bike'),
    run: inp.sweatRateLPerHour ? inp.sweatRateLPerHour * 1.15 : estimateSweatRate(inp.temperatureC, inp.riderMassKg, 'run'),
  }
  // Drink a fraction of losses — more on the bike (easier to absorb).
  const drink = {
    bike: clamp(sweat.bike * 0.7, 0.4, 0.9),
    run: clamp(sweat.run * 0.5, 0.3, 0.7),
  }
  const hours: FuelHour[] = []
  const n = Math.ceil(tEnd / 3600)
  for (let h = 0; h < n; h++) {
    const h0 = h * 3600
    const h1 = Math.min(tEnd, h0 + 3600)
    const bikeS = overlap(h0, h1, tBikeStart, tBikeEnd)
    const runS = overlap(h0, h1, tRunStart, tEnd)
    const swimS = overlap(h0, h1, 0, tSwimEnd)
    const bf = bikeS / 3600
    const rf = runS / 3600
    const leg: FuelHour['leg'] =
      bikeS > 0.75 * (h1 - h0) ? 'bike' : runS > 0.75 * (h1 - h0) ? 'run' : swimS > 0.75 * (h1 - h0) ? 'swim' : 'mixed'
    hours.push({
      hour: h + 1,
      leg,
      carbsG: Math.round(inp.carbsPerHourBike * bf + inp.carbsPerHourRun * rf),
      fluidMl: Math.round((drink.bike * bf + drink.run * rf) * 1000),
      sodiumMg: Math.round(
        (sweat.bike * bf + sweat.run * rf) * inp.sweatSodiumMgPerL * SODIUM_REPLACE_FRACTION,
      ),
    })
  }
  const totalCarbs = hours.reduce((a, h) => a + h.carbsG, 0)
  const notes: string[] = []
  const bikeHours = pred.bike.timeSec / 3600
  if (bikeHours > 4) {
    notes.push(`Long day: ~${Math.round(totalCarbs / 10) * 10} g carbohydrate in total — rehearse the full-day volume in long bricks.`)
  }
  if (inp.carbsPerHourBike > 75) notes.push('≥75 g/h needs glucose:fructose (~1:0.8) and a trained gut.')
  if (inp.temperatureC >= 25) notes.push('Hot race: front-load fluids early on the bike while absorption is easy; ice at run aid stations.')
  notes.push(
    `Sodium sized from ${Math.round(inp.sweatSodiumMgPerL)} mg/L sweat × ${Math.round(SODIUM_REPLACE_FRACTION * 100)} % replacement — modest by design.`,
  )
  return {
    hours,
    totalCarbsG: totalCarbs,
    totalFluidMl: hours.reduce((a, h) => a + h.fluidMl, 0),
    totalSodiumMg: hours.reduce((a, h) => a + h.sodiumMg, 0),
    sweatRateLPerHour: Math.round(sweat.bike * 100) / 100,
    notes,
  }
}

/* ───────────────────────── sensitivity ───────────────────────── */

export function sensitivity(
  inp: PredictorInputs,
  courses: { bike: CourseProfile; run: CourseProfile },
): SensitivityItem[] {
  const base = predictRace(inp, courses).totalSec
  const pinnedIf = inp.bikeIf
  const tests: Array<{ key: string; label: string; mod: Partial<PredictorInputs> }> = [
    { key: 'ftp', label: 'FTP +10 W', mod: { ftpWatts: inp.ftpWatts + 10, bikeIf: pinnedIf } },
    { key: 'cda', label: 'CdA −0.01 m²', mod: { cda: inp.cda - 0.01 } },
    { key: 'run', label: 'Run threshold −10 s/km', mod: { runThresholdSecPerKm: inp.runThresholdSecPerKm - 10 } },
    { key: 'css', label: 'CSS −5 s/100 m', mod: { cssSecPer100m: inp.cssSecPer100m - 5 } },
    { key: 'mass', label: 'Body mass −2 kg', mod: { riderMassKg: inp.riderMassKg - 2 } },
  ]
  return tests
    .filter((t) => !(t.key === 'css' && inp.swimM <= 0) && !(t.key === 'run' && inp.runM <= 0))
    .map((t) => ({
      key: t.key,
      label: t.label,
      savedSec: base - predictRace({ ...inp, ...t.mod }, courses).totalSec,
    }))
    .sort((a, b) => b.savedSec - a.savedSec)
}
