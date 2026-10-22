import { describe, expect, it } from 'vitest'
import { normalizeActivity } from '../../server/services/sync/normalize'
import { isCurrentFitSummary, type FitSummary, type FitLapForm } from '../../server/services/sync/fitSummary'
import type { RawActivity } from '../../server/services/sync/intervalsIcu'
import { buildRunRows, buildSwimRows, ols, paceAdjust, runDrift, weekStart, techniqueInsights, weeklyForm, balanceStats } from '../../server/services/technique/analysis'

const SYNCED = '2026-10-09T12:00:00.000Z'
const raw = (extra: Record<string, unknown>): RawActivity =>
  ({ id: 'i1', type: 'Run', start_date_local: '2026-10-05T07:00:00', ...extra }) as RawActivity

describe('run dynamics normalization', () => {
  it('lifts dynamics from the intervals summary, converting step length to metres', () => {
    const a = normalizeActivity(
      raw({ average_stance_time: 251.2, average_stance_time_balance: 50.465, average_vertical_oscillation: 108.6, average_vertical_ratio: 10.2536, average_step_length: 1042.57 }),
      SYNCED,
    )
    expect(a.groundContactMs).toBe(251)
    expect(a.groundContactBalancePct).toBe(50.5)
    expect(a.verticalOscillationMm).toBe(108.6)
    expect(a.verticalRatioPct).toBe(10.25)
    expect(a.stepLengthM).toBe(1.043)
  })
  it('leaves dynamics null for non-run sports and sensor-less runs', () => {
    expect(normalizeActivity(raw({ type: 'Ride', average_stance_time: 250 }), SYNCED).groundContactMs).toBeNull()
    expect(normalizeActivity(raw({}), SYNCED).groundContactMs).toBeNull()
  })
  it('falls back to the FIT session dynamics when intervals has none', () => {
    const fit = { status: 'ok', version: 2, runForm: { groundContactMs: 240, groundContactBalancePct: 49.8, verticalOscillationMm: 95, verticalRatioPct: 9.1, stepLengthM: 1.1 } } as unknown as FitSummary
    expect(normalizeActivity(raw({}), SYNCED, fit).groundContactMs).toBe(240)
  })
  it('takes training effect, sweat and respiration only from a v2 FIT summary', () => {
    const v2 = { status: 'ok', version: 2, trainingEffectAerobic: 3, trainingEffectAnaerobic: 0.4, primaryBenefit: 2, estSweatLossMl: 780, avgRespirationBpm: 30, avgTempC: 14 } as unknown as FitSummary
    const a = normalizeActivity(raw({}), SYNCED, v2)
    expect([a.trainingEffectAerobic, a.estSweatLossMl, a.avgRespirationBpm, a.avgTempC]).toEqual([3, 780, 30, 14])
    const v1 = { status: 'ok', totalAscentM: 10 } as unknown as FitSummary
    expect(normalizeActivity(raw({}), SYNCED, v1).trainingEffectAerobic).toBeNull()
    expect(isCurrentFitSummary(v1)).toBe(false)
    expect(isCurrentFitSummary(v2)).toBe(true)
  })
  it('computes freestyle-only SWOLF from FIT lengths and ignores drill lengths', () => {
    const lengths = [
      ...Array.from({ length: 6 }, () => ({ sec: 50, strokes: 22, stroke: 'freestyle' })),
      { sec: 80, strokes: 40, stroke: 'breaststroke' },
      { sec: 60, strokes: null, stroke: 'freestyle' },
    ]
    const fit = { status: 'ok', version: 2, swim: { poolLengthM: 50, lengths } } as unknown as FitSummary
    const a = normalizeActivity(raw({ type: 'Swim' }), SYNCED, fit)
    expect(a.swimStrokesPerLength).toBe(22)
    expect(a.swimSecPerLength).toBe(50)
    expect(a.swolf).toBe(72)
    expect(a.swimPoolLengthM).toBe(50)
  })
})

/** Synthetic runs: GCT falls 12 ms per min/km of pace, with a recent 6 ms improvement. */
function runs(n: number, recentBonus = 0) {
  return Array.from({ length: n }, (_, i) => {
    const day = n - i
    const paceMin = 4.6 + ((i * 7) % 13) / 10 // 4.6 … 5.8 min/km
    const date = new Date(Date.parse('2026-10-09T00:00:00Z') - day * 86_400_000).toISOString().slice(0, 10)
    const recent = day <= 28
    const noise = ((i * 5) % 7) - 3
    const a = normalizeActivity(
      raw({
        id: `r${i}`,
        start_date_local: `${date}T07:00:00`,
        distance: 8000,
        moving_time: Math.round(8 * paceMin * 60),
        average_speed: 1000 / (paceMin * 60),
        average_heartrate: 145,
        average_cadence: 84,
        average_stance_time: 300 - 12 * (paceMin - 4.6) * 1.0 + noise - (recent ? recentBonus : 0),
        average_vertical_oscillation: 100 + noise / 2,
        average_vertical_ratio: 9.5,
        average_step_length: 1000 + 60 * (5.8 - paceMin),
        average_stance_time_balance: 50.2,
      }),
      SYNCED,
    )
    return { externalId: `r${i}`, activity: a, fit: null }
  })
}

describe('pace-adjusted form', () => {
  it('ols recovers a known line', () => {
    const xs = [1, 2, 3, 4, 5, 6, 7, 8, 9]
    const f = ols(xs, xs.map((x) => 3 + 2 * x))!
    expect(f.slope).toBeCloseTo(2, 6)
    expect(f.intercept).toBeCloseTo(3, 6)
    expect(f.r2).toBeCloseTo(1, 6)
  })
  it('needs at least 8 points', () => {
    expect(ols([1, 2, 3], [1, 2, 3])).toBeNull()
  })
  it('skips races, short runs and runs without dynamics', () => {
    const base = runs(10)
    const short = normalizeActivity(raw({ distance: 1500, average_stance_time: 250, moving_time: 500, average_speed: 3 }), SYNCED)
    const race = normalizeActivity(raw({ race: true, distance: 8000, average_stance_time: 250, moving_time: 2400, average_speed: 3.3 }), SYNCED)
    const none = normalizeActivity(raw({ distance: 8000, moving_time: 2400, average_speed: 3.3 }), SYNCED)
    const rows = buildRunRows([...base, ...[short, race, none].map((activity, i) => ({ externalId: `x${i}`, activity, fit: null }))])
    expect(rows).toHaveLength(10)
  })
  it('finds a recent ground-contact improvement at the same pace and reports it as positive', () => {
    const rows = buildRunRows(runs(80, 8))
    const adj = paceAdjust(rows, '2026-10-09')
    const gct = adj.find((a) => a.metric === 'gct')!
    expect(gct.slopePerMinKm).toBeLessThan(0)
    expect(gct.recent.meanResidual!).toBeLessThan(gct.previous.meanResidual! - 3)
    const ins = techniqueInsights({ today: '2026-10-09', run: rows, adjusted: adj, drifts: [], balance: balanceStats(rows), swim: [], sweat: [], weekly: weeklyForm(rows, adj) })
    const g = ins.find((i) => i.id === 'run-gct-adjusted')
    expect(g?.tone).toBe('positive')
    expect(g?.title).toMatch(/down/)
  })
  it('emits nothing when form is stable', () => {
    const rows = buildRunRows(runs(80, 0))
    const adj = paceAdjust(rows, '2026-10-09')
    const ins = techniqueInsights({ today: '2026-10-09', run: rows, adjusted: adj, drifts: [], balance: balanceStats(rows), swim: [], sweat: [], weekly: [] })
    expect(ins.filter((i) => i.id.endsWith('-adjusted'))).toEqual([])
  })
  it('weeks start on Monday', () => {
    expect(weekStart('2026-10-09')).toBe('2026-10-05') // Friday → Monday
    expect(weekStart('2026-10-05')).toBe('2026-10-05')
    expect(weekStart('2026-10-11')).toBe('2026-10-05') // Sunday
  })
})

describe('runDrift', () => {
  const lap = (gct: number, step: number): FitLapForm => ({ distanceM: 1000, timerSec: 330, avgHr: 150, avgCadence: 170, avgPower: 300, groundContactMs: gct, groundContactBalancePct: 50, verticalOscillationMm: 100, verticalRatioPct: 9.5, stepLengthM: step })
  it('compares the first third with the last third', () => {
    const d = runDrift([lap(240, 1.1), lap(240, 1.1), lap(242, 1.1), lap(250, 1.05), lap(255, 1.04), lap(258, 1.0)])!
    expect(d.laps).toBe(6)
    expect(d.gctPct!).toBeGreaterThan(4)
    expect(d.stepPct!).toBeLessThan(-5)
  })
  it('needs four full laps and ignores stub laps', () => {
    expect(runDrift([lap(240, 1.1), lap(240, 1.1), lap(240, 1.1)])).toBeNull()
    const stub = { ...lap(240, 1.1), distanceM: 200 }
    expect(runDrift([lap(240, 1.1), lap(240, 1.1), lap(240, 1.1), stub])).toBeNull()
    expect(runDrift(null)).toBeNull()
  })
})

describe('buildSwimRows', () => {
  it('normalizes to per-50 m so 25 m and 50 m pools compare', () => {
    const mk = (pool: number, strokesPerLen: number, secPerLen: number) =>
      normalizeActivity(
        raw({ type: 'Swim', average_speed: 0.9 }),
        SYNCED,
        { status: 'ok', version: 2, swim: { poolLengthM: pool, lengths: Array.from({ length: 8 }, () => ({ sec: secPerLen, strokes: strokesPerLen, stroke: 'freestyle' })) } } as unknown as FitSummary,
      )
    const rows = buildSwimRows([
      { externalId: 'a', activity: mk(25, 12, 24), fit: null },
      { externalId: 'b', activity: mk(50, 24, 48), fit: null },
    ])
    expect(rows[0]!.strokesPer50).toBe(24)
    expect(rows[1]!.strokesPer50).toBe(24)
    expect(rows[0]!.strokeLengthM).toBeCloseTo(2.08, 2)
  })
})
