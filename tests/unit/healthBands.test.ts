import { describe, it, expect } from 'vitest'
import { bandOf, baselineStats, zAgainst, BAND_MIN_POINTS } from '../../shared/healthBands'

/** Deterministic pseudo-random in [-1, 1). */
function rng(seed: number) {
  let s = seed
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296
    return (s / 4294967296) * 2 - 1
  }
}
/** 60 nights around `center` with roughly `spread` SD. */
const nights = (center: number, spread: number, seed = 7) => {
  const r = rng(seed)
  return Array.from({ length: 60 }, () => center + spread * 1.7 * r())
}

describe('bandOf', () => {
  it('cuts at +1 / -1 / -2 SD in the good direction', () => {
    expect(bandOf(1.2)).toBe('high')
    expect(bandOf(0.9)).toBe('good')
    expect(bandOf(-0.99)).toBe('good')
    expect(bandOf(-1.01)).toBe('low')
    expect(bandOf(-1.99)).toBe('low')
    expect(bandOf(-2.01)).toBe('warn')
    expect(bandOf(null)).toBe('unknown')
  })
  it('flips for lower-is-better metrics', () => {
    expect(bandOf(2.5, true)).toBe('warn')
    expect(bandOf(-1.5, true)).toBe('high')
  })
})

describe('baselineStats', () => {
  it('needs enough readings', () => {
    expect(baselineStats([80, 82, 85], { sdFloor: 0.04 })).toBeNull()
    expect(baselineStats(Array(BAND_MIN_POINTS).fill(80), { sdFloor: 0.04 })).not.toBeNull()
  })
  it('floors the SD so a flat baseline does not turn a wobble into a warning', () => {
    const b = baselineStats(Array(30).fill(48), { sdFloor: 0.02 })!
    expect(b.sd).toBeCloseTo(0.96, 5)
    expect(bandOf(zAgainst(49, b), true)).not.toBe('warn')
  })
  it('one illness night does not widen the HRV band (the Oct 13 case)', () => {
    const base = nights(85, 12)
    const clean = baselineStats(base, { log: true, sdFloor: 0.04 })!
    const sick = baselineStats([...base.slice(1), 26], { log: true, sdFloor: 0.04 })!
    expect(sick.n).toBe(clean.n - 1)
    expect(sick.sd).toBeLessThan(clean.sd * 1.1)
    // A 26 % drop (63 vs 85) reads as a real warning either way.
    expect(bandOf(zAgainst(63, sick, true))).toBe('warn')
  })
  it('HRV: 91 against ~85 is usual, not above (the Dec 2 case)', () => {
    const b = baselineStats(nights(85, 12), { log: true, sdFloor: 0.04 })!
    expect(b.center).toBeGreaterThan(80)
    expect(b.center).toBeLessThan(90)
    expect(bandOf(zAgainst(91, b, true))).toBe('good')
    expect(bandOf(zAgainst(110, b, true))).toBe('high')
    expect(bandOf(zAgainst(72, b, true))).toBe('low')
  })
  it('compares HRV on a log scale: the same relative drop means the same at any level', () => {
    const lo = baselineStats(nights(50, 5), { log: true, sdFloor: 0.04 })!
    const hi = baselineStats(nights(100, 10), { log: true, sdFloor: 0.04 })!
    expect(zAgainst(40, lo, true)).toBeCloseTo(zAgainst(80, hi, true)!, 1)
  })
})
