import { describe, it, expect } from 'vitest'
import {
  buildFitnessSeries,
  fitnessInputsFromRows,
  projectFitness,
} from '../../server/services/insights/fitness'

/**
 * Shared fitness series — one CTL/ATL source for every stats card. Pure
 * builder, so we feed synthetic activity + wellness rows.
 */

function dates(start: string, n: number): string[] {
  const out: string[] = []
  const d = new Date(`${start}T00:00:00Z`)
  for (let i = 0; i < n; i++) {
    out.push(d.toISOString().slice(0, 10))
    d.setUTCDate(d.getUTCDate() + 1)
  }
  return out
}

const act = (date: string, trainingLoad: number, ctl: number | null = null, atl: number | null = null) => ({
  date,
  trainingLoad,
  ctl,
  atl,
})

describe('buildFitnessSeries', () => {
  it('is gap-free across rest days', () => {
    const inputs = fitnessInputsFromRows(
      [act('2026-09-01', 80, 50, 60), act('2026-09-05', 100, 52, 70)],
      [],
    )
    const series = buildFitnessSeries({ startDate: '2026-09-01', endDate: '2026-09-10', inputs })
    expect(series.map((p) => p.date)).toEqual(dates('2026-09-01', 10))
    // Rest days in between are EWMA-computed, not missing.
    expect(series[1]!.source).toBe('computed')
    expect(series[1]!.ctl).toBeLessThan(50)
  })

  it('prefers wellness ctl/atl over per-activity values', () => {
    const inputs = fitnessInputsFromRows(
      [act('2026-09-01', 80, 50, 60)],
      [{ date: '2026-09-01', payload: { ctl: 55, atl: 65, rampRate: 3.2 } }],
    )
    const [p] = buildFitnessSeries({ startDate: '2026-09-01', endDate: '2026-09-01', inputs })
    expect(p).toMatchObject({ ctl: 55, atl: 65, tsb: -10, source: 'wellness', rampRate: 3.2 })
  })

  it('seeds the EWMA from the first intervals value, not from 0', () => {
    const inputs = fitnessInputsFromRows(
      [act('2026-09-01', 0, 70, 70), act('2026-09-02', 70)],
      [],
    )
    const series = buildFitnessSeries({ startDate: '2026-09-01', endDate: '2026-09-02', inputs })
    // Load equal to CTL keeps CTL flat — a 0-seed would give ~1.6.
    expect(series[1]!.ctl).toBeCloseTo(70, 0)
  })

  it('omits days before the first anchor instead of inventing a cold start', () => {
    const inputs = fitnessInputsFromRows([act('2026-09-01', 50), act('2026-09-03', 50, 40, 45)], [])
    const series = buildFitnessSeries({ startDate: '2026-09-01', endDate: '2026-09-04', inputs })
    expect(series[0]!.date).toBe('2026-09-03')
  })

  it('cold-starts from 0 only when there is no intervals value at all', () => {
    const inputs = fitnessInputsFromRows([act('2026-09-01', 42)], [])
    const series = buildFitnessSeries({ startDate: '2026-09-01', endDate: '2026-09-02', inputs })
    expect(series).toHaveLength(2)
    expect(series[0]!.ctl).toBeGreaterThan(0)
    expect(series[0]!.ctl).toBeLessThan(2)
  })

  it('starts a pure EWMA from the seed (Garmin-only history) instead of 0', () => {
    const inputs = fitnessInputsFromRows([act('2026-09-01', 0)], [])
    const series = buildFitnessSeries({
      startDate: '2026-09-01',
      endDate: '2026-09-02',
      inputs,
      seed: { ctl: 80, atl: 70 },
    })
    expect(series[0]!.source).toBe('computed')
    // One rest day: decays by e^(-1/42) and e^(-1/7), no cliff.
    expect(series[0]!.ctl).toBeCloseTo(80 * Math.exp(-1 / 42), 1)
    expect(series[0]!.atl).toBeCloseTo(70 * Math.exp(-1 / 7), 1)
  })

  it('ignores the seed when intervals anchors exist', () => {
    const inputs = fitnessInputsFromRows([act('2026-09-01', 50, 40, 45)], [])
    const series = buildFitnessSeries({ startDate: '2026-09-01', endDate: '2026-09-01', inputs, seed: { ctl: 80, atl: 70 } })
    expect(series[0]!.ctl).toBe(40)
  })

  it('decays to the end date and flags those days as projection', () => {
    const inputs = fitnessInputsFromRows(
      [],
      [{ date: '2026-09-01', payload: { ctl: 60, atl: 80 } }],
    )
    const series = buildFitnessSeries({ startDate: '2026-09-01', endDate: '2026-09-08', inputs })
    expect(series).toHaveLength(8)
    expect(series[0]!.isProjection).toBe(false)
    const last = series[7]!
    expect(last.isProjection).toBe(true)
    expect(last.ctl).toBeCloseTo(60 * Math.exp(-7 / 42), 0)
    expect(last.atl).toBeCloseTo(80 * Math.exp(-1), 0)
    // ATL decays faster → form rises.
    expect(last.tsb).toBeGreaterThan(series[0]!.tsb)
  })

  it('reads wellness payloads defensively (fields missing before resync)', () => {
    const inputs = fitnessInputsFromRows(
      [act('2026-09-01', 50, 30, 30)],
      [
        { date: '2026-09-01', payload: { hrvRmssd: 60 } },
        { date: '2026-09-02', payload: null },
        { date: '2026-09-03', payload: { ctl: 'n/a', atl: 20 } },
      ],
    )
    expect(inputs.wellnessAnchors.size).toBe(0)
    const series = buildFitnessSeries({ startDate: '2026-09-01', endDate: '2026-09-03', inputs })
    expect(series.map((p) => p.source)).toEqual(['activity', 'computed', 'computed'])
  })

  it('sums same-day load regardless of activity order', () => {
    const a = fitnessInputsFromRows([act('2026-09-01', 30, 50, 55), act('2026-09-01', 40, 50, 55)], [])
    const b = fitnessInputsFromRows([act('2026-09-01', 40, 50, 55), act('2026-09-01', 30, 50, 55)], [])
    const sa = buildFitnessSeries({ startDate: '2026-09-01', endDate: '2026-09-01', inputs: a })
    const sb = buildFitnessSeries({ startDate: '2026-09-01', endDate: '2026-09-01', inputs: b })
    expect(sa).toEqual(sb)
    expect(sa[0]!.load).toBe(70)
  })
})

describe('projectFitness', () => {
  it('projects from the seed day exclusive with the given load', () => {
    const out = projectFitness({
      seed: { date: '2026-09-01', ctl: 50, atl: 50 },
      endDate: '2026-09-03',
      loadForDate: () => 50,
    })
    expect(out.map((p) => p.date)).toEqual(['2026-09-02', '2026-09-03'])
    expect(out.every((p) => p.isProjection)).toBe(true)
    expect(out[1]!.ctl).toBeCloseTo(50, 5)
  })
})
