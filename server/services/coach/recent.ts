/**
 * Pure mappers from stored intervals.icu rows (normalized `payload` +
 * optional untouched `raw`) to the compact shapes the coach model sees.
 *
 * Kept free of DB / Nitro imports so they can be unit-tested directly. Every
 * read is defensive: payload shapes evolve (normalizer fixes, new fields) and
 * rows synced by older code may lack keys entirely.
 */

/* ─────────────────────────── Shapes ───────────────────────────────────── */

export type CoachWellnessEntry = {
  date: string
  /** RMSSD in ms (normalized payload key: `hrvRmssd`). */
  hrv: number | null
  restingHr: number | null
  /** Hours, 1 decimal (normalized payload key: `sleepDurationSec`). */
  sleepHours: number | null
  sleepScore: number | null
  readiness: number | null
  /** intervals.icu subjective 1-4 scales; 1 = best for all four (low soreness/fatigue,
   *  great mood, extreme motivation). */
  soreness: number | null
  fatigue: number | null
  motivation: number | null
  mood: number | null
  ctl: number | null
  atl: number | null
  rampRate: number | null
}

export type CoachSyncedWorkout = {
  date: string | null
  sport: string | null
  title: string | null
  durationMin: number
  distanceKm: number
  trainingLoad: number | null
  /** Intensity factor as a fraction (normalized from intervals `icu_intensity`, e.g. 0.78). */
  intensity: number | null
  avgHr: number | null
  avgPower: number | null
  normalizedPower: number | null
  /** "m:ss" per km — runs only. */
  pacePerKm: string | null
  /** "m:ss" per 100m — swims only. */
  pacePer100m: string | null
  /** 1-10 RPE (normalized `perceivedExertion`). Out-of-range values are
   *  dropped defensively for rows synced before the normalizer fix. */
  rpe: number | null
  /** Aerobic (Pa:HR / Pw:HR) decoupling %, when intervals computed it. */
  decouplingPct: number | null
  /** intervals.icu estimated FTP from this ride, when present. */
  estimatedFtp: number | null
  /** NP (or GAP speed) ÷ avg HR — compare like-for-like sessions over time. */
  efficiencyFactor: number | null
  isRace: boolean | null
}

export type BaselineSignal = {
  /** Most recent non-null value. */
  latest: number | null
  /** Mean of the last 7 days (needs ≥3 values). */
  mean7d: number | null
  /** Mean / SD over the 60-day window (needs ≥14 values). */
  mean60d: number | null
  sd60d: number | null
  /** (mean7d − mean60d) / mean60d × 100. */
  deviationPct: number | null
  /** (mean7d − mean60d) / sd60d. */
  zScore: number | null
  /** |z| < 1 → normal. Interpretation is metric-specific (low HRV / high RHR = strain). */
  flag: 'low' | 'normal' | 'high' | 'insufficient_data'
  samples7d: number
  samples60d: number
}

export type WellnessBaselines = {
  hrv: BaselineSignal
  restingHr: BaselineSignal
}

export type FitnessSnapshot = {
  ctl: number | null
  atl: number | null
  /** Form = CTL − ATL (intervals.icu convention). */
  tsb: number | null
  rampRate: number | null
  asOf: string | null
  source: 'wellness' | 'activity' | null
}

/* ─────────────────────────── Primitive readers ─────────────────────────── */

type Bag = Record<string, unknown>

function num(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v)
    return Number.isFinite(n) ? n : null
  }
  return null
}

function firstNum(bags: Array<Bag | null | undefined>, keys: string[]): number | null {
  for (const bag of bags) {
    if (!bag) continue
    for (const k of keys) {
      const n = num(bag[k])
      if (n !== null) return n
    }
  }
  return null
}

function round(n: number | null, dp = 0): number | null {
  if (n === null) return null
  const f = 10 ** dp
  return Math.round(n * f) / f
}

function fmtMinSec(totalSec: number | null): string | null {
  if (totalSec === null || !Number.isFinite(totalSec) || totalSec <= 0) return null
  const s = Math.round(totalSec)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/* ─────────────────────────── Wellness ─────────────────────────────────── */

/**
 * Map one `intervals_icu_wellness` row. The normalized payload stores
 * `hrvRmssd` and `sleepDurationSec` (NOT `hrv` / `sleepHours`) — reading the
 * wrong keys made every coach turn see null HRV and sleep.
 */
export function mapWellnessRow(row: {
  entryDate: string
  payload: unknown
  raw?: unknown
}): CoachWellnessEntry {
  const p = (row.payload ?? {}) as Bag
  // Untouched intervals.icu JSON (when captured) uses the same camelCase keys
  // for ctl / atl / rampRate / mood, so it doubles as a fallback source.
  const r = (row.raw ?? null) as Bag | null
  const sleepSec = firstNum([p], ['sleepDurationSec'])
  const legacySleepHours = firstNum([p], ['sleepHours'])
  return {
    date: row.entryDate,
    hrv: firstNum([p], ['hrvRmssd', 'hrv']),
    restingHr: firstNum([p], ['restingHr']),
    sleepHours:
      sleepSec !== null && sleepSec > 0 ? round(sleepSec / 3600, 1) : legacySleepHours,
    sleepScore: firstNum([p], ['sleepScore']),
    readiness: firstNum([p], ['readiness']),
    soreness: firstNum([p], ['soreness']),
    fatigue: firstNum([p], ['fatigue']),
    motivation: firstNum([p], ['motivation']),
    mood: firstNum([p, r], ['mood']),
    ctl: round(firstNum([p, r], ['ctl']), 1),
    atl: round(firstNum([p, r], ['atl']), 1),
    rampRate: round(firstNum([p, r], ['rampRate']), 1),
  }
}

function mean(xs: number[]): number | null {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null
}

function sampleSd(xs: number[], m: number): number | null {
  if (xs.length < 2) return null
  const v = xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1)
  return Math.sqrt(v)
}

const MIN_7D = 3
const MIN_60D = 14

/**
 * 7-day mean vs 60-day mean ± SD for a series of (date, value) pairs.
 * `todayIso` anchors the windows: 7d = (today−6 … today), 60d = (today−59 … today).
 */
export function computeBaseline(
  series: Array<{ date: string; value: number | null }>,
  todayIso: string,
): BaselineSignal {
  const today = Date.parse(`${todayIso}T00:00:00Z`)
  const daysAgo = (d: string) => Math.round((today - Date.parse(`${d}T00:00:00Z`)) / 86_400_000)
  const valid = series
    .filter((e): e is { date: string; value: number } => e.value !== null && e.value > 0)
    .filter((e) => {
      const n = daysAgo(e.date)
      return n >= 0 && n < 60
    })
    .sort((a, b) => b.date.localeCompare(a.date))

  const last7 = valid.filter((e) => daysAgo(e.date) < 7).map((e) => e.value)
  const all60 = valid.map((e) => e.value)
  const m7 = last7.length >= MIN_7D ? mean(last7) : null
  const m60 = all60.length >= MIN_60D ? mean(all60) : null
  const sd = m60 !== null ? sampleSd(all60, m60) : null
  const deviationPct = m7 !== null && m60 ? ((m7 - m60) / m60) * 100 : null
  const z = m7 !== null && m60 !== null && sd ? (m7 - m60) / sd : null

  let flag: BaselineSignal['flag'] = 'insufficient_data'
  if (z !== null) flag = z <= -1 ? 'low' : z >= 1 ? 'high' : 'normal'
  // Zero-variance baseline (e.g. a device that rounds to the same value every
  // day): fall back to a ±5% band on the deviation.
  else if (deviationPct !== null)
    flag = deviationPct <= -5 ? 'low' : deviationPct >= 5 ? 'high' : 'normal'

  return {
    latest: valid[0]?.value ?? null,
    mean7d: round(m7, 1),
    mean60d: round(m60, 1),
    sd60d: round(sd, 1),
    deviationPct: round(deviationPct, 1),
    zScore: round(z, 2),
    flag,
    samples7d: last7.length,
    samples60d: all60.length,
  }
}

export function computeWellnessBaselines(
  entries: CoachWellnessEntry[],
  todayIso: string,
): WellnessBaselines {
  return {
    hrv: computeBaseline(
      entries.map((e) => ({ date: e.date, value: e.hrv })),
      todayIso,
    ),
    restingHr: computeBaseline(
      entries.map((e) => ({ date: e.date, value: e.restingHr })),
      todayIso,
    ),
  }
}

/* ─────────────────────────── Workouts ─────────────────────────────────── */

export function mapSyncedWorkout(row: {
  workoutDate: string | null
  sportType: string | null
  payload: unknown
  raw?: unknown
}): CoachSyncedWorkout {
  const p = (row.payload ?? {}) as Bag
  const r = (row.raw ?? null) as Bag | null
  const sport = (typeof p.sport === 'string' ? p.sport : null) ?? row.sportType
  const paceSecPerKm = firstNum([p], ['paceSecondsPerKm'])
  const rpeRaw = firstNum([p], ['perceivedExertion'])
  const durationSec = firstNum([p], ['durationSec', 'movingTimeSec']) ?? 0
  const distanceM = firstNum([p], ['distanceM']) ?? 0
  const isRace = typeof p.isRace === 'boolean' ? p.isRace : null

  return {
    date: (typeof p.date === 'string' ? p.date : null) ?? row.workoutDate,
    sport,
    title: typeof p.title === 'string' ? p.title : null,
    durationMin: Math.round(durationSec / 60),
    distanceKm: Math.round((distanceM / 1000) * 10) / 10,
    trainingLoad: round(firstNum([p], ['trainingLoad'])),
    intensity: round(firstNum([p], ['intensity'])),
    avgHr: round(firstNum([p], ['avgHr'])),
    avgPower: round(firstNum([p], ['avgPower'])),
    normalizedPower: round(firstNum([p], ['weightedAvgPower', 'normalizedPower'])),
    pacePerKm: sport === 'run' ? fmtMinSec(paceSecPerKm) : null,
    pacePer100m: sport === 'swim' && paceSecPerKm ? fmtMinSec(paceSecPerKm / 10) : null,
    rpe: rpeRaw !== null && rpeRaw >= 1 && rpeRaw <= 10 ? round(rpeRaw, 1) : null,
    decouplingPct: round(firstNum([p, r], ['decouplingPct', 'decoupling']), 1),
    estimatedFtp: round(firstNum([p, r], ['estimatedFtp', 'icu_pm_ftp', 'icu_eftp'])),
    efficiencyFactor: round(firstNum([p, r], ['efficiencyFactor', 'icu_efficiency_factor']), 2),
    isRace,
  }
}

/* ─────────────────────────── Fitness (CTL/ATL/TSB) ─────────────────────── */

/**
 * Current fitness. Prefers the most recent wellness row carrying ctl/atl
 * (intervals' daily fitness curve); falls back to the most recent activity's
 * `ctl`/`atl` snapshot. Both inputs are expected newest-first.
 */
export function pickFitness(
  wellness: CoachWellnessEntry[],
  workouts: Array<{ workoutDate: string | null; payload: unknown }>,
): FitnessSnapshot {
  const w = wellness.find((e) => e.ctl !== null && e.atl !== null)
  if (w) {
    return {
      ctl: w.ctl,
      atl: w.atl,
      tsb: round((w.ctl ?? 0) - (w.atl ?? 0), 1),
      rampRate: w.rampRate,
      asOf: w.date,
      source: 'wellness',
    }
  }
  for (const row of workouts) {
    const p = (row.payload ?? {}) as Bag
    const ctl = firstNum([p], ['ctl'])
    const atl = firstNum([p], ['atl'])
    if (ctl === null || atl === null) continue
    return {
      ctl: round(ctl, 1),
      atl: round(atl, 1),
      tsb: round(ctl - atl, 1),
      rampRate: null,
      asOf: (typeof p.date === 'string' ? p.date : null) ?? row.workoutDate,
      source: 'activity',
    }
  }
  return { ctl: null, atl: null, tsb: null, rampRate: null, asOf: null, source: null }
}
