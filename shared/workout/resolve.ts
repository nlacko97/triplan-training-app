import { defaultPaceUnit, fmtPaceSecs, fmtSpeedAsPace, PACE_UNITS } from './format'
import { speedAtHr } from './hrPace'
import type { SportSettings, TargetSpec, WorkoutDoc, WorkoutSport, WorkoutStep } from './types'

/**
 * Resolve a parsed workout against the athlete's intervals.icu sport settings:
 * absolute targets (W / bpm / pace), estimated durations for distance steps,
 * a flat timeline for the chart, and totals (time, distance, load).
 *
 * The estimates follow intervals' own rules, checked against their parser:
 *  - Distance steps: duration = distance / speed. Speed comes from the pace
 *    target's midpoint (ranges average SPEEDS, not paces). With no pace
 *    target it's 30 km/h for rides and the Z2-pace midpoint for runs.
 *  - Zone midpoints: Z1 spans [0.8 × top, top]. The open-ended top PACE zone
 *    spans [low, 1.1 × low]; the top POWER zone keeps its literal 999 %.
 *    Zone ranges run from the low edge of the first zone to the high edge of
 *    the last.
 *  - Load: any power target → NP over a 1 Hz series (30 s rolling, steps
 *    without power count as 0 W), load = h × IF² × 100. Otherwise per step:
 *    pace IF = speed / threshold speed, HR → HRSS (TRIMP vs LTHR).
 */

/** Defaults intervals.icu uses for a fresh athlete, for when a zone list is missing. */
export const DEFAULT_POWER_ZONES = [55, 75, 90, 105, 120, 150, 999]
export const DEFAULT_PACE_ZONES = [77.5, 87.7, 94.3, 100, 103.4, 111.5, 999]
/** % of LTHR (Friel); only used when the athlete has no HR zones. */
const DEFAULT_HR_ZONES_PCT_LTHR = [81, 89, 93, 99, 102, 106, 999]
const RIDE_DEFAULT_SPEED = 30 / 3.6

export type TargetKind = 'power' | 'hr' | 'pace'

export type ResolvedStep = {
  /** Index path into `doc.steps` (`[i]` or `[i, j]`). */
  path: number[]
  /** 1-based repetition for steps inside a repeat. */
  rep?: { index: number; count: number }
  text?: string
  /** Seconds from the start of the workout. */
  start: number
  duration: number
  /** True when `duration` is an estimate (distance-based step). */
  estimated: boolean
  /** Metres: given for distance steps, estimated for time steps with a pace target. */
  distance?: number
  /** The target dimension that drives the chart and the zone colour. */
  primary: TargetKind | null
  /** Intensity as a fraction of threshold (FTP, LTHR or threshold speed); ramps use start ≠ end. */
  intensity: { start: number; end: number } | null
  /**
   * The primary target as an absolute band in native units (W, bpm, or m/s for
   * pace; lo <= hi), for comparing against what was actually done. Null when
   * the athlete's settings can't resolve it.
   */
  target: { kind: TargetKind; lo: number; hi: number } | null
  /** 1-based zone of the primary target, for colouring; null when unknown. */
  zone: number | null
  labels: string[]
  step: WorkoutStep
}

export type ResolvedWorkout = {
  /** Doc with estimated durations filled in, like intervals' own `workout_doc`. */
  doc: WorkoutDoc
  timeline: ResolvedStep[]
  totals: {
    duration: number
    distance: number
    load: number | null
    /** NP-based for power workouts, otherwise time-weighted. */
    intensityFactor: number | null
    normalizedPower: number | null
    /** True when any duration is estimated from a distance. */
    estimated: boolean
  }
  /** Settings missing for the targets used (e.g. no FTP) → shown as % only. */
  missing: string[]
}

type Range = { lo: number; hi: number }

/* ───────────────────────── zone geometry ───────────────────────── */

/** Bounds of 1-based zone `k` in a list of upper bounds. `openTop` → [low, 1.1 × low]. */
function zoneBounds(zones: number[], k: number, openTop: boolean): Range | null {
  if (k < 1 || k > zones.length) return null
  const hi = zones[k - 1]!
  const lo = k === 1 ? 0.8 * hi : zones[k - 2]!
  if (openTop && hi >= 999) return { lo, hi: lo * 1.1 }
  return { lo, hi }
}

function zoneRange(zones: number[], spec: TargetSpec, openTop: boolean): Range | null {
  const a = Number(spec.value ?? spec.start)
  const b = Number(spec.value ?? spec.end)
  const za = zoneBounds(zones, a, openTop)
  const zb = zoneBounds(zones, b, openTop)
  if (!za || !zb) return null
  return { lo: za.lo, hi: zb.hi }
}

function specRange(spec: TargetSpec): Range {
  if (spec.value !== undefined) return { lo: Number(spec.value), hi: Number(spec.value) }
  return { lo: Number(spec.start), hi: Number(spec.end) }
}

const mid = (r: Range) => (r.lo + r.hi) / 2

/** 1-based zone containing `x`, given upper bounds. */
function zoneOf(zones: number[], x: number): number {
  for (let i = 0; i < zones.length; i++) if (x <= zones[i]! + 1e-9) return i + 1
  return zones.length
}

/* ───────────────────────── per-target resolution ───────────────────────── */

type Resolved = {
  /** Fraction of threshold, low/high (ramps: start/end). */
  frac: Range | null
  /** Speed in m/s (pace targets only), low/high in the same order as the spec. */
  speed?: Range
  /** Watts / bpm (power / hr), as displayed. */
  abs?: Range
  /** Watts used for load (zone midpoints follow intervals, incl. the literal 999 % top zone). */
  loadAbs?: Range
  /** A midpoint used for estimates, as a fraction of threshold. */
  midFrac: number | null
  label: string
  zone: number | null
}

function rangeStr(r: Range, dp = 0): string {
  const f = (n: number) => (dp ? n.toFixed(dp) : String(Math.round(n)))
  return Math.abs(r.hi - r.lo) < 1e-6 ? f(r.lo) : `${f(r.lo)}–${f(r.hi)}`
}

function pctStr(r: Range): string {
  const f = (n: number) => String(Math.round(n * 10) / 10)
  return Math.abs(r.hi - r.lo) < 1e-6 ? `${f(r.lo)}%` : `${f(r.lo)}–${f(r.hi)}%`
}

function resolvePower(spec: TargetSpec, s: SportSettings): Resolved {
  const ftp = s.ftp ?? null
  const zones = s.powerZones?.length ? s.powerZones : DEFAULT_POWER_ZONES
  const names = s.powerZoneNames ?? []
  let pct: Range | null = null
  let label = ''
  let midPct: number | null = null
  let loadPct: Range | null = null

  switch (spec.units) {
    case '%ftp': {
      pct = specRange(spec)
      midPct = mid(pct)
      label = `${pctStr(pct)} FTP`
      break
    }
    case 'w': {
      const w = specRange(spec)
      if (ftp) {
        pct = { lo: (w.lo / ftp) * 100, hi: (w.hi / ftp) * 100 }
        midPct = mid(pct)
      }
      return {
        frac: pct && { lo: pct.lo / 100, hi: pct.hi / 100 },
        abs: w,
        midFrac: midPct != null ? midPct / 100 : null,
        loadAbs: w,
        label: `${rangeStr(w)} W${pct ? ` · ${pctStr({ lo: Math.round(pct.lo), hi: Math.round(pct.hi) })}` : ''}`,
        zone: midPct != null ? zoneOf(zones, midPct) : null,
      }
    }
    case 'power_zone': {
      const raw = spec.value ?? spec.start
      if (typeof raw === 'string' || typeof spec.end === 'string') {
        return { frac: null, midFrac: null, label: `Custom zone ${String(raw).slice(1)}`, zone: null }
      }
      const sweet = zones.length + 2
      const lo = Number(spec.value ?? spec.start)
      const hi = Number(spec.value ?? spec.end)
      const bounds = (z: number) => (z === sweet ? { lo: 84, hi: 97 } : zoneBounds(zones, z, false))
      const a = bounds(lo)
      const b = bounds(hi)
      if (!a || !b) return { frac: null, midFrac: null, label: `Z${lo}`, zone: null }
      const r = { lo: a.lo, hi: b.hi }
      midPct = mid(r)
      loadPct = r
      pct = r.hi >= 999 ? { lo: r.lo, hi: r.lo * 1.1 } : r
      const zl = (z: number) => (z === sweet ? 'SS' : `Z${z}`)
      const name = lo === hi ? (lo === sweet ? 'Sweet spot' : names[lo - 1]) : null
      label = lo === hi ? (lo === sweet ? 'Sweet spot' : `Z${lo}${name ? ` ${name}` : ''}`) : `${zl(lo)}–${zl(hi)}`
      if (lo === 1 && hi === 1) pct = { lo: 0, hi: pct.hi }
      break
    }
    case '%mmp': {
      const r = specRange(spec)
      const d = spec.mmp_duration ?? 300
      const p = s.criticalPower && s.wPrime ? s.criticalPower + s.wPrime / d : ftp
      const durLabel = d % 60 === 0 ? `${d / 60}m` : `${d}s`
      if (p && ftp) {
        pct = { lo: (r.lo / 100) * (p / ftp) * 100, hi: (r.hi / 100) * (p / ftp) * 100 }
        midPct = mid(pct)
      }
      label = `${pctStr(r)} MMP ${durLabel}`
      break
    }
  }

  const abs = ftp && pct ? { lo: (pct.lo / 100) * ftp, hi: (pct.hi / 100) * ftp } : undefined
  const lp = loadPct ?? pct
  const loadAbs = ftp && lp ? { lo: (lp.lo / 100) * ftp, hi: (lp.hi / 100) * ftp } : undefined
  const absLabel = abs ? (pct && pct.hi >= 999 ? ` · >${Math.round(abs.lo)} W` : ` · ${rangeStr(abs)} W`) : ''
  return {
    frac: pct && { lo: pct.lo / 100, hi: Math.min(pct.hi, 999) / 100 },
    abs,
    loadAbs,
    midFrac: midPct != null ? midPct / 100 : null,
    label: label + absLabel,
    zone: midPct != null ? zoneOf(zones, midPct) : null,
  }
}

function resolveHr(spec: TargetSpec, s: SportSettings): Resolved {
  const lthr = s.lthr ?? null
  const maxHr = s.maxHr ?? null
  const zones = s.hrZones?.length
    ? s.hrZones
    : lthr
      ? DEFAULT_HR_ZONES_PCT_LTHR.map((p) => (p >= 999 ? maxHr ?? lthr * 1.1 : (p / 100) * lthr))
      : null
  const names = s.hrZoneNames ?? []
  let bpm: Range | null = null
  let label = ''
  switch (spec.units) {
    case '%hr': {
      const r = specRange(spec)
      label = `${pctStr(r)} HR`
      if (maxHr) bpm = { lo: (r.lo / 100) * maxHr, hi: (r.hi / 100) * maxHr }
      break
    }
    case '%lthr': {
      const r = specRange(spec)
      label = `${pctStr(r)} LTHR`
      if (lthr) bpm = { lo: (r.lo / 100) * lthr, hi: (r.hi / 100) * lthr }
      break
    }
    case 'hr_zone': {
      const a = Number(spec.value ?? spec.start)
      const b = Number(spec.value ?? spec.end)
      const name = a === b ? names[a - 1] : null
      label = a === b ? `Z${a} HR${name ? ` ${name}` : ''}` : `Z${a}–Z${b} HR`
      if (zones) {
        const za = zoneBounds(zones, a, false)
        const zb = zoneBounds(zones, b, false)
        if (za && zb) bpm = { lo: za.lo, hi: zb.hi }
      }
      break
    }
  }
  if (!bpm) return { frac: null, midFrac: null, label, zone: null }
  const shown = spec.units === 'hr_zone' && Number(spec.value ?? spec.start) === 1 ? { lo: 0, hi: bpm.hi } : bpm
  return {
    abs: bpm,
    frac: lthr ? { lo: bpm.lo / lthr, hi: bpm.hi / lthr } : null,
    midFrac: lthr ? mid(bpm) / lthr : null,
    label: `${label} · ${shown.lo ? rangeStr(shown) : `<${Math.round(shown.hi)}`} bpm${hrPaceSuffix(shown, s)}`,
    zone: zones ? zoneOf(zones, mid(bpm)) : null,
  }
}

/**
 * "≈ 6:01–5:24/km" from the athlete's own HR → speed fit (runs only). Open
 * ends (Z1 has no floor) show one side only. Empty outside the fitted range.
 */
function hrPaceSuffix(bpm: Range, s: SportSettings): string {
  const m = s.hrSpeedModel
  if (!m) return ''
  const unit = defaultPaceUnit(s.paceUnits)
  const slow = bpm.lo ? speedAtHr(m, bpm.lo) : null
  const fast = speedAtHr(m, bpm.hi)
  const p = (v: number) => fmtSpeedAsPace(v, unit)
  if (slow && fast && Math.abs(fast - slow) > 1e-6) return ` · ≈${p(slow).replace(PACE_UNITS[unit]!.label, '')}–${p(fast)}`
  if (!bpm.lo && fast) return ` · slower than ≈${p(fast)}`
  if (slow && !fast) return ` · faster than ≈${p(slow)}`
  if (fast) return ` · ≈${p(fast)}`
  return ''
}

function resolvePace(spec: TargetSpec, s: SportSettings): Resolved {
  const thr = s.thresholdPace ?? null
  const zones = s.paceZones?.length ? s.paceZones : DEFAULT_PACE_ZONES
  const names = s.paceZoneNames ?? []
  const unit = defaultPaceUnit(s.paceUnits)
  let speed: Range | null = null
  let midSpeed: number | null = null
  let label = ''

  if (spec.units === '%pace' || spec.units === 'pace_zone') {
    const pct = spec.units === '%pace' ? specRange(spec) : zoneRange(zones, spec, true)
    const a = Number(spec.value ?? spec.start)
    const b = Number(spec.value ?? spec.end)
    if (spec.units === '%pace') label = `${pctStr(specRange(spec))} Pace`
    else {
      const name = a === b ? names[a - 1] : null
      label = a === b ? `Z${a} Pace${name && name !== `Zone ${a}` ? ` ${name}` : ''}` : `Z${a}–Z${b} Pace`
    }
    if (pct && thr) {
      speed = { lo: (pct.lo / 100) * thr, hi: (pct.hi / 100) * thr }
      midSpeed = (mid(pct) / 100) * thr
    }
    if (!speed) {
      return {
        frac: pct && { lo: pct.lo / 100, hi: pct.hi / 100 },
        midFrac: pct ? mid(pct) / 100 : null,
        label,
        zone: pct ? zoneOf(zones, mid(pct)) : null,
      }
    }
  } else {
    // Absolute pace: secs per unit.
    const key = spec.units === 'secs' ? unit : spec.units.replace('secs/', '')
    const u = PACE_UNITS[key] ?? PACE_UNITS.km!
    const r = specRange(spec)
    speed = { lo: u.metres / r.lo, hi: u.metres / r.hi }
    midSpeed = (speed.lo + speed.hi) / 2
    label = `${rangeStr({ lo: r.lo, hi: r.hi }) === String(r.lo) ? fmtPaceSecs(r.lo) : `${fmtPaceSecs(r.lo)}–${fmtPaceSecs(r.hi)}`}${u.label}`
    return {
      speed,
      frac: thr ? { lo: speed.lo / thr, hi: speed.hi / thr } : null,
      midFrac: thr ? midSpeed / thr : null,
      label,
      zone: thr ? zoneOf(zones, (midSpeed / thr) * 100) : null,
    }
  }

  const slow = Math.min(speed.lo, speed.hi)
  const fast = Math.max(speed.lo, speed.hi)
  const paceLabel =
    Math.abs(fast - slow) < 1e-6
      ? fmtSpeedAsPace(fast, unit)
      : `${fmtSpeedAsPace(slow, unit).replace(PACE_UNITS[unit]!.label, '')}–${fmtSpeedAsPace(fast, unit)}`
  return {
    speed,
    frac: { lo: speed.lo / thr!, hi: speed.hi / thr! },
    midFrac: midSpeed! / thr!,
    label: `${label} · ${paceLabel}`,
    zone: zoneOf(zones, (midSpeed! / thr!) * 100),
  }
}

/* ───────────────────────── step resolution ───────────────────────── */

const PRIMARY_ORDER: Record<WorkoutSport, TargetKind[]> = {
  bike: ['power', 'hr', 'pace'],
  run: ['pace', 'hr', 'power'],
  swim: ['pace', 'hr', 'power'],
}

type StepInfo = {
  duration: number
  estimated: boolean
  distance?: number
  primary: TargetKind | null
  res: Partial<Record<TargetKind, Resolved>>
  labels: string[]
}

function resolveStep(step: WorkoutStep, sport: WorkoutSport, s: SportSettings): StepInfo {
  const res: Partial<Record<TargetKind, Resolved>> = {}
  if (step.power) res.power = resolvePower(step.power, s)
  if (step.hr) res.hr = resolveHr(step.hr, s)
  if (step.pace) res.pace = resolvePace(step.pace, s)
  const primary = PRIMARY_ORDER[sport].find((k) => res[k]) ?? null

  // Speed for distance estimates / distance for pace-targeted time steps.
  let speed: number | null = null
  if (res.pace?.speed) speed = (res.pace.speed.lo + res.pace.speed.hi) / 2
  else if (res.pace && res.pace.midFrac != null && s.thresholdPace) speed = res.pace.midFrac * s.thresholdPace

  let duration = step.duration ?? 0
  let estimated = false
  let distance = step.distance
  if (step.distance !== undefined) {
    let v = speed
    if (v == null) {
      if (sport === 'bike') v = RIDE_DEFAULT_SPEED
      else {
        const zones = s.paceZones?.length ? s.paceZones : DEFAULT_PACE_ZONES
        const z2 = zoneBounds(zones, 2, true)
        v = s.thresholdPace && z2 ? (mid(z2) / 100) * s.thresholdPace : sport === 'swim' ? 100 / 150 : 1000 / 360
      }
    }
    duration = Math.round(step.distance / v)
    estimated = true
  } else if (speed != null && duration) {
    distance = duration * speed
  }

  const labels: string[] = []
  for (const k of PRIMARY_ORDER[sport]) if (res[k]) labels.push(res[k]!.label)
  if (step.cadence) {
    const c = specRange(step.cadence)
    labels.push(`${rangeStr(c)} rpm`)
  }
  return { duration, estimated, distance, primary, res, labels }
}

/* ───────────────────────── load ───────────────────────── */

function trimp(hr: number, rest: number, max: number): number {
  const r = (hr - rest) / (max - rest)
  return r * Math.exp(1.92 * r)
}

function wattsAt(info: StepInfo, frac: number): number {
  const a = info.res.power?.loadAbs
  if (!a) return 0
  return a.lo + (a.hi - a.lo) * frac
}

function normalizedPower(series: number[]): number {
  if (!series.length) return 0
  if (series.length < 30) {
    return series.reduce((a, b) => a + b, 0) / series.length
  }
  let sum = 0
  for (let i = 0; i < 30; i++) sum += series[i]!
  let acc = 0
  let n = 0
  for (let i = 29; i < series.length; i++) {
    if (i > 29) sum += series[i]! - series[i - 30]!
    acc += (sum / 30) ** 4
    n++
  }
  return (acc / n) ** 0.25
}

/* ───────────────────────── entry point ───────────────────────── */

export function resolveWorkout(doc: WorkoutDoc, sport: WorkoutSport, settings: SportSettings): ResolvedWorkout {
  const timeline: ResolvedStep[] = []
  const missing = new Set<string>()
  const outSteps: WorkoutStep[] = []
  const infos: StepInfo[] = []
  let t = 0

  const emit = (step: WorkoutStep, info: StepInfo, path: number[], rep?: ResolvedStep['rep']) => {
    const p = info.primary ? info.res[info.primary]! : null
    let intensity: ResolvedStep['intensity'] = null
    if (p?.frac) {
      // Ramps go start → end; flat ranges draw at their midpoint.
      intensity = step.ramp ? { start: p.frac.lo, end: p.frac.hi } : { start: mid(p.frac), end: mid(p.frac) }
    }
    if (step.maxeffort && !intensity) intensity = { start: 1.6, end: 1.6 }
    let target: ResolvedStep['target'] = null
    if (p && info.primary) {
      const band = info.primary === 'pace' ? p.speed : p.abs
      if (band) {
        let lo = Math.min(band.lo, band.hi)
        const hi = Math.max(band.lo, band.hi)
        // Zone 1 has no floor: going easier than it is still on target (a Z1–Z2 pace
        // recovery jog is "anything slower than Z2's top", walking included).
        if (info.primary === 'hr' && step.hr?.units === 'hr_zone' && Number(step.hr.value ?? step.hr.start) === 1) lo = 0
        if (info.primary === 'pace' && step.pace?.units === 'pace_zone' && Number(step.pace.value ?? step.pace.start) === 1) lo = 0
        target = { kind: info.primary, lo, hi }
      }
    }
    timeline.push({
      path,
      rep,
      text: step.text,
      start: t,
      duration: info.duration,
      estimated: info.estimated,
      distance: info.distance,
      primary: info.primary,
      intensity,
      target,
      zone: step.maxeffort && !p ? 7 : (p?.zone ?? null),
      labels: info.labels,
      step,
    })
    infos.push(info)
    t += info.duration
  }

  doc.steps.forEach((step, i) => {
    if (step.steps) {
      const kids = step.steps.map((k) => resolveStep(k, sport, settings))
      const count = step.reps ?? 1
      for (let r = 0; r < count; r++) {
        step.steps.forEach((k, j) => emit(k, kids[j]!, [i, j], { index: r + 1, count }))
      }
      const steps = step.steps.map((k, j) => withDuration(k, kids[j]!))
      outSteps.push({
        ...step,
        steps,
        duration: count * kids.reduce((a, k) => a + k.duration, 0),
        distance: step.distance ?? 0,
      })
    } else {
      const info = resolveStep(step, sport, settings)
      emit(step, info, [i])
      outSteps.push(withDuration(step, info))
    }
  })

  // What's missing to resolve the targets used.
  for (const info of infos) {
    if (info.res.power && !settings.ftp) missing.add('FTP')
    if (info.res.hr && !info.res.hr.abs) missing.add('LTHR / max HR')
    if (info.res.pace && !info.res.pace.speed && !settings.thresholdPace) missing.add('threshold pace')
  }

  const duration = timeline.reduce((a, s) => a + s.duration, 0)
  const distance = timeline.reduce((a, s) => a + (s.distance ?? 0), 0)

  // Load, by target type (matches intervals):
  //  - HR-only steps → HRSS (TRIMP vs an hour at LTHR).
  //  - Pace steps (with a threshold pace) → IF = their average speed /
  //    threshold, load = h × IF² × 100 over those steps.
  //  - Everything else, when the workout has power targets and an FTP, is one
  //    1 Hz power stream (untargeted / freeride seconds count as 0 W) → NP.
  const kind = (idx: number): 'power' | 'hr' | 'pace' | 'none' => {
    const st = timeline[idx]!.step
    const info = infos[idx]!
    if (st.power) return 'power'
    if (st.hr && info.res.hr?.abs) return 'hr'
    if (st.pace && info.res.pace?.midFrac != null && settings.thresholdPace) return 'pace'
    return 'none'
  }
  const kinds = timeline.map((_, idx) => kind(idx))
  let load: number | null = null
  let intensityFactor: number | null = null
  let normalizedPowerW: number | null = null
  const add = (x: number) => (load = (load ?? 0) + x)

  if (settings.ftp && kinds.includes('power')) {
    const series: number[] = []
    timeline.forEach((s, idx) => {
      if (kinds[idx] === 'hr' || kinds[idx] === 'pace') return
      const info = infos[idx]!
      const n = Math.round(s.duration)
      for (let k = 0; k < n; k++) {
        const f = s.step.ramp && n > 1 ? k / (n - 1) : 0.5
        // intervals works in whole watts, truncated.
        series.push(s.step.power ? Math.floor(wattsAt(info, f)) : 0)
      }
    })
    normalizedPowerW = normalizedPower(series)
    intensityFactor = normalizedPowerW / settings.ftp
    add((series.length / 3600) * intensityFactor ** 2 * 100)
  }

  const paceIdx = kinds.flatMap((k, idx) => (k === 'pace' ? [idx] : []))
  if (paceIdx.length && settings.thresholdPace) {
    const dist = paceIdx.reduce((a, idx) => a + (timeline[idx]!.distance ?? 0), 0)
    const dur = paceIdx.reduce((a, idx) => a + timeline[idx]!.duration, 0)
    if (dur > 0) {
      const f = dist / dur / settings.thresholdPace
      add((dur / 3600) * f * f * 100)
      if (intensityFactor == null) intensityFactor = f
    }
  }

  if (settings.lthr && settings.maxHr && kinds.includes('hr')) {
    const rest = settings.restingHr ?? 50
    const ref = trimp(settings.lthr, rest, settings.maxHr)
    let sum = 0
    let dur = 0
    timeline.forEach((s, idx) => {
      if (kinds[idx] !== 'hr') return
      sum += (s.duration / 3600) * (trimp(mid(infos[idx]!.res.hr!.abs!), rest, settings.maxHr!) / ref) * 100
      dur += s.duration
    })
    add(sum)
    if (intensityFactor == null && dur > 0) intensityFactor = Math.sqrt(sum / 100 / (dur / 3600))
  }

  return {
    doc: { steps: outSteps },
    timeline,
    totals: {
      duration,
      distance,
      load: load != null ? Math.round(load) : null,
      intensityFactor,
      normalizedPower: normalizedPowerW != null ? Math.round(normalizedPowerW) : null,
      estimated: timeline.some((s) => s.estimated),
    },
    missing: [...missing],
  }
}

function withDuration(step: WorkoutStep, info: StepInfo): WorkoutStep {
  return { ...step, duration: info.duration }
}

/** intervals sport-settings JSON → our SportSettings. */
export function sportSettingsFromIntervals(
  raw: Record<string, unknown> | null | undefined,
  restingHr?: number | null,
): SportSettings {
  if (!raw) return {}
  const n = (k: string) => (typeof raw[k] === 'number' ? (raw[k] as number) : null)
  const arr = (k: string) =>
    Array.isArray(raw[k]) && (raw[k] as unknown[]).every((x) => typeof x === 'number') ? (raw[k] as number[]) : null
  const names = (k: string) =>
    Array.isArray(raw[k]) && (raw[k] as unknown[]).every((x) => typeof x === 'string') ? (raw[k] as string[]) : null
  const mmp = (raw.mmp_model ?? null) as Record<string, unknown> | null
  return {
    ftp: n('ftp'),
    lthr: n('lthr'),
    maxHr: n('max_hr'),
    restingHr: restingHr ?? null,
    thresholdPace: n('threshold_pace'),
    paceUnits: typeof raw.pace_units === 'string' ? raw.pace_units : null,
    powerZones: arr('power_zones'),
    hrZones: arr('hr_zones'),
    paceZones: arr('pace_zones'),
    powerZoneNames: names('power_zone_names'),
    hrZoneNames: names('hr_zone_names'),
    paceZoneNames: names('pace_zone_names'),
    criticalPower: mmp && typeof mmp.criticalPower === 'number' ? mmp.criticalPower : null,
    wPrime: mmp && typeof mmp.wPrime === 'number' ? mmp.wPrime : null,
  }
}

/** A zone band as the app stores it (athlete_metrics): `high` null = open-ended. */
export type AppZoneBand = { name?: string; low?: number | null; high?: number | null }

/** The app's own thresholds and zones for one sport (Settings → Metrics + threshold history). */
export type AppSportThresholds = {
  ftp?: number | null
  lthr?: number | null
  maxHr?: number | null
  restingHr?: number | null
  /** Runs: threshold pace in s/km. Swims: CSS in s/100 m. */
  thresholdSecs?: number | null
  /** bpm bands, low → high. */
  hrZones?: AppZoneBand[] | null
  /** Watt bands, low → high. */
  powerZones?: AppZoneBand[] | null
  /** s/km bands, slow → fast, and the threshold they were derived from. */
  paceZones?: AppZoneBand[] | null
  paceZonesThresholdSecs?: number | null
}

const zoneName = (b: AppZoneBand) => (b.name ?? '').replace(/^Z\d+\s*·\s*/, '') || null
const pos = (v: number | null | undefined): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0

/**
 * SportSettings in intervals' encoding from the app's own thresholds, for
 * athletes without intervals.icu (Garmin-only). HR zones are upper bounds in
 * bpm (the top one = max HR), power and pace zones upper bounds in % of FTP /
 * threshold speed (999 = open). Missing zone lists fall back to the resolver's
 * defaults.
 */
export function sportSettingsFromThresholds(sport: WorkoutSport, t: AppSportThresholds): SportSettings {
  const out: SportSettings = {
    ftp: sport === 'bike' && pos(t.ftp) ? t.ftp : null,
    lthr: pos(t.lthr) ? t.lthr : null,
    maxHr: pos(t.maxHr) ? t.maxHr : null,
    restingHr: pos(t.restingHr) ? t.restingHr : null,
    thresholdPace: null,
    paceUnits: sport === 'swim' ? 'SECS_100M' : sport === 'run' ? 'MINS_KM' : null,
  }
  if (pos(t.thresholdSecs) && sport !== 'bike') out.thresholdPace = (sport === 'swim' ? 100 : 1000) / t.thresholdSecs

  const hr = t.hrZones ?? []
  const hrTops = hr.slice(0, -1).map((b) => b.high)
  if (hr.length >= 2 && hrTops.every(pos)) {
    const top = out.maxHr && out.maxHr > hrTops.at(-1)! ? out.maxHr : Math.round(hrTops.at(-1)! * 1.1)
    out.hrZones = [...(hrTops as number[]), top]
    out.hrZoneNames = hr.map(zoneName).every(Boolean) ? (hr.map(zoneName) as string[]) : null
  }

  const pw = t.powerZones ?? []
  const pwTops = pw.slice(0, -1).map((b) => b.high)
  if (sport === 'bike' && out.ftp && pw.length >= 2 && pwTops.every(pos)) {
    out.powerZones = [...(pwTops as number[]).map((w) => Math.round((w / out.ftp!) * 100)), 999]
    out.powerZoneNames = pw.map(zoneName).every(Boolean) ? (pw.map(zoneName) as string[]) : null
  }

  // Pace bands run slow → fast; a band's fast edge (`low`, s/km) is its upper speed bound.
  const pc = t.paceZones ?? []
  const pcThr = t.paceZonesThresholdSecs ?? t.thresholdSecs
  const pcLows = pc.slice(0, -1).map((b) => b.low)
  if (sport === 'run' && pos(pcThr) && pc.length >= 2 && pcLows.every(pos)) {
    out.paceZones = [...(pcLows as number[]).map((secs) => Math.round((pcThr / secs) * 1000) / 10), 999]
    out.paceZoneNames = pc.map(zoneName).every(Boolean) ? (pc.map(zoneName) as string[]) : null
  }
  return out
}

/** Human description of one target for this athlete, e.g. "Z2 HR · 138–153 bpm · ≈6:01–5:24/km". */
export function describeTarget(kind: TargetKind, spec: TargetSpec, settings: SportSettings): string {
  if (kind === 'power') return resolvePower(spec, settings).label
  if (kind === 'hr') return resolveHr(spec, settings).label
  return resolvePace(spec, settings).label
}
