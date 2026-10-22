import type { AthleteMetricsInput } from './metrics'

/**
 * Training-zone derivation. Pure functions — both server (auto-recompute on
 * metrics save) and client (preview zones in the metrics form) use these.
 *
 * Power: Coggan 7-zone system (% FTP).
 * HR: 5 zones as % of threshold HR (threshold ≈ 0.92 × max HR when not set).
 * Pace: Friel-style 5-zone system (% threshold pace).
 *
 * `low` and `high` describe the inclusive lower / exclusive upper bound:
 *   - Power / HR: watts / bpm (low ≤ value < high). Top zone uses `Infinity`.
 *   - Pace: seconds-per-km. Slower pace = higher number, so within each band
 *     low < high reads as "fast end → slow end".
 */
export type ZoneBand = {
  name: string
  low: number
  high: number
}

export type DerivedZones = {
  power: ZoneBand[] | null
  pace: ZoneBand[] | null
  hr: ZoneBand[] | null
}

const POWER_FACTORS: { name: string; high: number }[] = [
  { name: 'Z1 · Active Recovery', high: 0.55 },
  { name: 'Z2 · Endurance', high: 0.75 },
  { name: 'Z3 · Tempo', high: 0.9 },
  { name: 'Z4 · Threshold', high: 1.05 },
  { name: 'Z5 · VO₂max', high: 1.2 },
  { name: 'Z6 · Anaerobic', high: 1.5 },
  { name: 'Z7 · Neuromuscular', high: Infinity },
]

const HR_FACTORS: { name: string; high: number }[] = [
  // Percent of threshold HR. Z1 tops out at 80% (stock Friel's 85% labels
  // genuinely easy aerobic running as "recovery"); matches the intervals.icu
  // bike set (139/155/162/173 at LTHR 174).
  { name: 'Z1 · Recovery', high: 0.8 },
  { name: 'Z2 · Aerobic', high: 0.89 },
  { name: 'Z3 · Tempo', high: 0.93 },
  { name: 'Z4 · Threshold', high: 1.0 },
  { name: 'Z5 · VO₂max', high: Infinity },
]

// Pace zones expressed as multipliers of threshold pace (seconds per km).
// > 1.0 = slower than threshold, < 1.0 = faster. Bands run slow → fast.
const PACE_FACTORS: { name: string; lowMult: number; highMult: number }[] = [
  { name: 'Z1 · Recovery', lowMult: 1.29, highMult: Infinity },
  { name: 'Z2 · Aerobic', lowMult: 1.14, highMult: 1.29 },
  { name: 'Z3 · Tempo', lowMult: 1.06, highMult: 1.14 },
  { name: 'Z4 · Threshold', lowMult: 0.99, highMult: 1.06 },
  { name: 'Z5 · VO₂max', lowMult: 0, highMult: 0.99 },
]

export function derivePowerZones(ftpWatts: number | null | undefined): ZoneBand[] | null {
  if (!ftpWatts || ftpWatts <= 0) return null
  let low = 0
  return POWER_FACTORS.map((band) => {
    const high = band.high === Infinity ? Infinity : Math.round(ftpWatts * band.high)
    const zone: ZoneBand = { name: band.name, low, high }
    low = high
    return zone
  })
}

export function deriveHrZones(
  maxHr: number | null | undefined,
  explicit?: { hrZone1Bpm?: number | null; hrZone2Bpm?: number | null; hrZone3Bpm?: number | null; hrZone4Bpm?: number | null } | null,
): ZoneBand[] | null {
  const z1 = explicit?.hrZone1Bpm
  const z2 = explicit?.hrZone2Bpm
  const z3 = explicit?.hrZone3Bpm
  const z4 = explicit?.hrZone4Bpm
  // Use explicit boundaries if all 4 are present and ascending
  if (z1 && z2 && z3 && z4 && z1 < z2 && z2 < z3 && z3 < z4) {
    return [
      { name: 'Z1 · Recovery', low: 0, high: z1 },
      { name: 'Z2 · Aerobic', low: z1, high: z2 },
      { name: 'Z3 · Tempo', low: z2, high: z3 },
      { name: 'Z4 · Threshold', low: z3, high: z4 },
      { name: 'Z5 · VO₂max', low: z4, high: Infinity },
    ]
  }
  if (!maxHr || maxHr <= 0) return null
  // Friel approximation: threshold HR ≈ 92% of max HR.
  const thresholdHr = maxHr * 0.92
  let low = 0
  return HR_FACTORS.map((band) => {
    const high = band.high === Infinity ? Infinity : Math.round(thresholdHr * band.high)
    const zone: ZoneBand = { name: band.name, low, high }
    low = high
    return zone
  })
}

export function derivePaceZones(
  thresholdPacePerKmSeconds: number | null | undefined,
): ZoneBand[] | null {
  if (!thresholdPacePerKmSeconds || thresholdPacePerKmSeconds <= 0) return null
  return PACE_FACTORS.map((band) => ({
    name: band.name,
    low: band.lowMult === 0 ? 0 : Math.round(thresholdPacePerKmSeconds * band.lowMult),
    high:
      band.highMult === Infinity
        ? Infinity
        : Math.round(thresholdPacePerKmSeconds * band.highMult),
  }))
}

export function deriveZones(metrics: AthleteMetricsInput): DerivedZones {
  return {
    power: derivePowerZones(metrics.ftpWatts ?? null),
    hr: deriveHrZones(metrics.maxHr ?? null, metrics),
    pace: derivePaceZones(metrics.thresholdPacePerKmSeconds ?? null),
  }
}

/**
 * Format helpers — keep them next to the derivation so display code can't drift
 * from the underlying units.
 */
export function formatPaceSeconds(seconds: number): string {
  if (!Number.isFinite(seconds)) return '∞'
  const m = Math.floor(Math.round(seconds) / 60)
  const s = Math.round(seconds) % 60
  return `${m}:${s.toString().padStart(2, '0')}`
}

export function formatZoneBoundary(value: number, unit: 'watts' | 'bpm' | 'pace'): string {
  if (!Number.isFinite(value)) return '∞'
  if (unit === 'pace') return formatPaceSeconds(value)
  return String(Math.round(value))
}
