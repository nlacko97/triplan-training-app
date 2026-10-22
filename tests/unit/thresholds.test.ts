import { describe, expect, it } from 'vitest'
import {
  bestRepGroup,
  bestRollingMean,
  cssFromPair,
  fitCriticalSpeed,
  ftpFromCurve,
  materialDelta,
  median,
  pickEffort,
  weightedMedian,
} from '../../server/services/thresholds/math'
import { metricsPatch } from '../../server/services/thresholds/apply'
import { resampleHr } from '../../server/services/thresholds/estimators'

describe('fitCriticalSpeed', () => {
  it("recovers CS and D' from a 3k + 800 m pair", () => {
    // CS 3.7 m/s, D' 120 m
    const t800 = (800 - 120) / 3.7
    const t3k = (3000 - 120) / 3.7
    const fit = fitCriticalSpeed({ distanceM: 800, timeSec: t800 }, { distanceM: 3000, timeSec: t3k })!
    expect(fit.csMps).toBeCloseTo(3.7, 6)
    expect(fit.dPrimeM).toBeCloseTo(120, 4)
    expect(fit.csPaceSecPerKm).toBeCloseTo(270.27, 1)
  })
  it('is order independent', () => {
    const a = { distanceM: 800, timeSec: 202 }
    const b = { distanceM: 3000, timeSec: 782 }
    expect(fitCriticalSpeed(a, b)).toEqual(fitCriticalSpeed(b, a))
  })
  it('rejects impossible fits (negative D\') and degenerate input', () => {
    expect(fitCriticalSpeed({ distanceM: 800, timeSec: 300 }, { distanceM: 3000, timeSec: 700 })).toBeNull()
    expect(fitCriticalSpeed({ distanceM: 800, timeSec: 200 }, { distanceM: 800, timeSec: 300 })).toBeNull()
  })
})

describe('pickEffort', () => {
  it('chooses the effort closest to the target duration inside the window', () => {
    const d = [400, 800, 1000, 3000]
    const t = [90, 202, 254, 782]
    expect(pickEffort(d, t, 210, 120, 330)?.distanceM).toBe(800)
    expect(pickEffort(d, t, 720, 540, 1080)?.distanceM).toBe(3000)
    expect(pickEffort(d, t, 2000, 1800, 2400)).toBeNull()
  })
})

describe('cssFromPair', () => {
  it('computes (t400 - t200) / 2 per 100 m', () => {
    expect(cssFromPair(240, 500)).toBe(130)
    expect(cssFromPair(237, 483)).toBe(123)
  })
  it('rejects non-comparable efforts', () => {
    expect(cssFromPair(252, 432)).toBeNull() // 400 faster per metre than the 200
    expect(cssFromPair(202, 500)).toBeNull() // 400 pace absurdly slower than 200
  })
})

describe('ftpFromCurve', () => {
  it('takes the larger of 20min*0.95 and 8min*0.90', () => {
    expect(ftpFromCurve(248, 271)).toMatchObject({ basis: '8min' })
    expect(ftpFromCurve(248, 271)!.value).toBeCloseTo(243.9, 1)
    expect(ftpFromCurve(300, 310)).toMatchObject({ basis: '20min', value: 285 })
  })
  it('works with one input and null with none', () => {
    expect(ftpFromCurve(200, null)!.value).toBe(190)
    expect(ftpFromCurve(null, null)).toBeNull()
  })
})

describe('materialDelta', () => {
  it('applies the per-metric proposal thresholds', () => {
    expect(materialDelta('ftp', 237, 244)).toBe(false) // 2.95%
    expect(materialDelta('ftp', 237, 245)).toBe(true)
    expect(materialDelta('run_threshold_pace', 310, 305)).toBe(true)
    expect(materialDelta('run_threshold_pace', 310, 306)).toBe(false)
    expect(materialDelta('css', 131, 128)).toBe(true)
    expect(materialDelta('css', 131, 129)).toBe(false)
    expect(materialDelta('lthr', 164, 167)).toBe(true)
    expect(materialDelta('lthr', 164, 166)).toBe(false)
    expect(materialDelta('ftp', null, 200)).toBe(true)
  })
})

describe('statistics helpers', () => {
  it('median and weighted median', () => {
    expect(median([3, 1, 2])).toBe(2)
    expect(median([1, 2, 3, 4])).toBe(2.5)
    expect(weightedMedian([{ value: 200, weight: 1 }, { value: 240, weight: 2 }, { value: 300, weight: 1 }])).toBe(240)
    expect(weightedMedian([{ value: 200, weight: 1 }, { value: 300, weight: 3 }])).toBe(300)
  })
  it('bestRollingMean finds the hardest window and skips gaps', () => {
    const hr = [100, 100, 150, 160, 100, 100]
    expect(bestRollingMean(hr, 2)).toEqual({ mean: 155, start: 2 })
    expect(bestRollingMean([150, NaN, 150, 150], 2)!.start).toBe(2)
    expect(bestRollingMean([1, 2], 5)).toBeNull()
  })
  it('resampleHr drops spikes and bridges short gaps only', () => {
    const out = resampleHr([0, 1, 2, 10], [150, 300, 152, 155])
    expect(out[1]).toBe(150) // spike removed, gap carried
    expect(out[5]).toBe(152) // carried <= 5 s
    expect(Number.isNaN(out[8])).toBe(true) // long gap stays NaN
    expect(out[10]).toBe(155)
  })
})

describe('bestRepGroup', () => {
  it('finds 3 x 1k at a consistent pace', () => {
    const reps = [
      { distance: 1000, timeSec: 276 },
      { distance: 1000, timeSec: 274 },
      { distance: 1000, timeSec: 278 },
      { distance: 400, timeSec: 80 },
      { distance: 1000, timeSec: 330 },
    ]
    const g = bestRepGroup(reps)!
    expect(g.count).toBe(3)
    expect(g.paceSecPerKm).toBeCloseTo(276, 0)
  })
  it('returns null for fewer than 3 matching reps', () => {
    expect(bestRepGroup([{ distance: 1000, timeSec: 270 }, { distance: 1000, timeSec: 300 }, { distance: 1000, timeSec: 340 }])).toBeNull()
  })
})

describe('metricsPatch', () => {
  it('maps each metric to its athlete_metrics field', () => {
    expect(metricsPatch('ftp', 244.4, {}, '2026-10-07')).toEqual({ ftpWatts: 244, ftpTestDate: '2026-10-07', ftpTestType: 'estimate' })
    expect(metricsPatch('css', 123, {}, '2026-10-07')).toEqual({ cssSecondsPer100m: 123, cssTestDate: '2026-10-07' })
    expect(metricsPatch('run_threshold_pace', 286, {}, 'x')).toEqual({ thresholdPacePerKmSeconds: 286 })
  })
  it('rescales explicit HR zones around the new LTHR, preserving their shape', () => {
    const stored = { hrZone1Bpm: 120, hrZone2Bpm: 150, hrZone3Bpm: 158, hrZone4Bpm: 164 }
    const p = metricsPatch('lthr', 172, stored, 'x') as Record<string, number>
    expect(p.hrZone4Bpm).toBe(172)
    expect(p.hrZone1Bpm).toBe(Math.round(172 * (120 / 164)))
    expect(p.hrZone1Bpm! < p.hrZone2Bpm! && p.hrZone2Bpm! < p.hrZone3Bpm! && p.hrZone3Bpm! < p.hrZone4Bpm!).toBe(true)
  })
  it('falls back to the default LTHR shares without explicit zones', () => {
    const p = metricsPatch('lthr', 170, {}, 'x') as Record<string, number>
    expect(p).toEqual({ hrZone1Bpm: 136, hrZone2Bpm: 151, hrZone3Bpm: 158, hrZone4Bpm: 170 })
  })
})
