/**
 * Cycling power ↔ speed physics (steady state, no wind, no acceleration):
 *
 *   P · η = v · ( m·g·Crr·cosθ + m·g·sinθ + ½·ρ·CdA·v² )
 *
 * Pure functions — unit-tested in tests/unit/predictorPhysics.test.ts.
 */

export const G = 9.80665
export const DRIVETRAIN_EFFICIENCY = 0.976

export type BikePhysics = {
  /** Total system mass (rider + bike + kit), kg. */
  massKg: number
  cda: number
  crr: number
  /** Air density, kg/m³. */
  rho: number
  eta?: number
}

/**
 * Air density from altitude (ISA pressure) and air temperature (dry air).
 * Sea level 15 °C → 1.225; 750 m at 29 °C → ~1.08.
 */
export function airDensity(altitudeM: number, temperatureC: number): number {
  const p = 101_325 * Math.pow(1 - 2.25577e-5 * altitudeM, 5.25588)
  return p / (287.05 * (temperatureC + 273.15))
}

/** Power at the pedals required to hold `v` m/s on `gradePct`. Can be negative (coasting surplus). */
export function powerForSpeed(v: number, gradePct: number, p: BikePhysics): number {
  const theta = Math.atan(gradePct / 100)
  const eta = p.eta ?? DRIVETRAIN_EFFICIENCY
  const fGravity = p.massKg * G * Math.sin(theta)
  const fRoll = p.massKg * G * p.crr * Math.cos(theta)
  const fAero = 0.5 * p.rho * p.cda * v * v
  return (v * (fGravity + fRoll + fAero)) / eta
}

/**
 * Steady speed (m/s) for a given pedal power. Monotonic in v for v ≥ 0, so a
 * bisection is exact and robust; a steep descent with P = 0 resolves to its
 * terminal (coasting) speed.
 */
export function speedForPower(powerW: number, gradePct: number, p: BikePhysics): number {
  let lo = 0
  let hi = 40 // 144 km/h ceiling
  if (powerForSpeed(hi, gradePct, p) < powerW) return hi
  // At v→0 required power → 0⁺ uphill/flat; on a descent it is negative, so
  // any power ≥ 0 sustains some speed > 0.
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2
    if (powerForSpeed(mid, gradePct, p) > powerW) hi = mid
    else lo = mid
  }
  return (lo + hi) / 2
}

/** NP over (power, seconds) pieces — 4th-power mean, the segment analogue of Coggan NP. */
export function normalizedPower(pieces: Array<{ powerW: number; timeSec: number }>): number {
  let num = 0
  let den = 0
  for (const { powerW, timeSec } of pieces) {
    num += Math.pow(Math.max(0, powerW), 4) * timeSec
    den += timeSec
  }
  return den > 0 ? Math.pow(num / den, 0.25) : 0
}
