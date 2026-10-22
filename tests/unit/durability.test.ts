import { describe, it, expect } from 'vitest'
import { computeDurability, parseIntervalsStreams, type DurabilityStreams } from '../../server/services/durability/metrics'
import { buildKjFade, buildTrend, toPoint, type DurabilityCandidate } from '../../server/services/durability/summary'

const range = (n: number) => Array.from({ length: n }, (_, i) => i)

function bike(sec: number, fn: (i: number) => { w: number; hr: number }): DurabilityStreams {
  const t = range(sec)
  const s = t.map(fn)
  return {
    time: t,
    watts: s.map((x) => x.w),
    heartrate: s.map((x) => x.hr),
    velocity: t.map(() => 8),
    distance: null,
    altitude: null,
    cadence: null,
  }
}

describe('computeDurability (bike)', () => {
  it('reports ~0% decoupling for a steady ride', () => {
    const r = computeDurability(bike(3 * 3600, () => ({ w: 200, hr: 140 })), { sport: 'bike' })
    expect(r.status).toBe('ok')
    if (r.status !== 'ok') return
    expect(Math.abs(r.decouplingPct!)).toBeLessThan(0.5)
    expect(r.durabilityIndex!.ratio).toBeCloseTo(1, 1)
  })

  it('reports positive decoupling when HR drifts at constant power', () => {
    const r = computeDurability(bike(3 * 3600, (i) => ({ w: 200, hr: 130 + (i / 10800) * 15 })), { sport: 'bike' })
    if (r.status !== 'ok') throw new Error('expected ok')
    expect(r.decouplingPct!).toBeGreaterThan(4)
    expect(r.hrDriftAtMatchedOutput!.bpm).toBeGreaterThan(3)
  })

  it('shows kJ fade when late power drops', () => {
    // 200 W for 2h (1440 kJ), then 170 W: best 20 after 1000 kJ < fresh.
    const r = computeDurability(bike(3 * 3600, (i) => ({ w: i < 7200 ? 200 : 170, hr: 140 })), { sport: 'bike' })
    if (r.status !== 'ok') throw new Error('expected ok')
    expect(r.totalKj).toBeGreaterThan(1900)
    const fresh = r.kj!.find((b) => b.kj === 0)!
    const after1k = r.kj!.find((b) => b.kj === 1000)!
    expect(fresh.best20).toBeGreaterThan(190)
    expect(after1k.best20!).toBeLessThanOrEqual(fresh.best20!)
    expect(r.durabilityIndex!.ratio).toBeLessThan(0.95)
  })

  it('excludes coasting from moving time', () => {
    const r = computeDurability(bike(2 * 3600, (i) => ({ w: i % 600 < 100 ? 0 : 200, hr: 140 })), { sport: 'bike' })
    if (r.status !== 'ok') throw new Error('expected ok')
    expect(r.movingSec).toBeLessThan(2 * 3600 * 0.9)
  })

  it('is unavailable without HR', () => {
    const s = bike(2 * 3600, () => ({ w: 200, hr: 140 }))
    const r = computeDurability({ ...s, heartrate: null }, { sport: 'bike' })
    expect(r.status).toBe('unavailable')
  })

  it('is unavailable for sessions below the minimum', () => {
    const r = computeDurability(bike(1800, () => ({ w: 200, hr: 140 })), { sport: 'bike' })
    expect(r.status).toBe('unavailable')
  })
})

describe('computeDurability (run)', () => {
  const run = (sec: number, fn: (i: number) => { v: number; hr: number; cad: number }): DurabilityStreams => {
    const t = range(sec)
    const s = t.map(fn)
    return {
      time: t,
      watts: null,
      heartrate: s.map((x) => x.hr),
      velocity: s.map((x) => x.v),
      distance: null,
      altitude: null,
      cadence: s.map((x) => x.cad),
    }
  }

  it('detects negative splits and cadence fade', () => {
    const r = computeDurability(
      run(4500, (i) => ({ v: 3 + (i / 4500) * 0.3, hr: 150, cad: 88 - (i / 4500) * 4 })),
      { sport: 'run' },
    )
    if (r.status !== 'ok') throw new Error('expected ok')
    expect(r.durabilityIndex!.ratio).toBeGreaterThan(1.03)
    expect(r.cadenceFade!.pct).toBeLessThan(-2)
    expect(r.flags).toContain('no_altitude')
    expect(r.kj).toBeNull()
  })
})

describe('parseIntervalsStreams', () => {
  it('parses the array-of-{type,data} shape', () => {
    const raw = [
      { type: 'time', data: range(10) },
      { type: 'watts', data: range(10).map(() => 100) },
      { type: 'heartrate', data: range(10).map(() => 120) },
    ]
    const s = parseIntervalsStreams(raw)
    expect(s?.watts?.length).toBe(10)
    expect(s?.heartrate?.[0]).toBe(120)
  })
  it('returns null for junk', () => {
    expect(parseIntervalsStreams(null)).toBeNull()
    expect(parseIntervalsStreams({})).toBeNull()
  })
})

describe('summary', () => {
  const cand = (id: string, date: string, dec: number | null): DurabilityCandidate => ({
    externalId: id, date, sport: 'bike', title: id, durationSec: 10000, isTrainer: false, isRace: false, payloadDecoupling: dec,
  })

  it('falls back to payload decoupling when no record', () => {
    const p = toPoint(cand('a', '2026-09-01', 3.2), undefined)
    expect(p.source).toBe('payload')
    expect(p.decouplingPct).toBe(3.2)
    expect(toPoint(cand('b', '2026-09-01', null), undefined).source).toBe('pending')
  })

  it('builds a trend and tolerates empty kJ', () => {
    const pts = [cand('a', '2026-09-01', 3), cand('b', '2026-09-10', 5)].map((c) => toPoint(c, undefined))
    const t = buildTrend(pts)
    expect(t.length).toBe(2)
    expect(t[1]!.decouplingPct).toBe(4)
    expect(buildKjFade(pts)).toBeNull()
  })
})
