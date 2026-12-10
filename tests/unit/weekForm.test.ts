import { describe, expect, it } from 'vitest'
import { buildWeekForm } from '../../server/services/plan/weekForm'
import { outlineWeekLoads, projectRaceFitness } from '../../server/services/insights/projection'

const isoAdd = (d: string, n: number) => new Date(new Date(`${d}T00:00:00Z`).getTime() + n * 86_400_000).toISOString().slice(0, 10)

/** Flat history: CTL/ATL 80 every day, 80 load a day, ending `today`. */
function history(today: string, days = 60, v = 80) {
  return Array.from({ length: days }, (_, i) => ({ date: isoAdd(today, i - days + 1), ctl: v, atl: v, load: v }))
}
const plan = { startDate: '2026-10-26', endDate: '2027-07-11' }
const run = (id: number, date: string, durationMin: number, title = 'Easy run') => ({
  id,
  type: 'run' as const,
  title,
  durationMin,
  scheduledDate: date,
})

describe('buildWeekForm', () => {
  const today = '2026-11-25' // Wednesday of the week starting 2026-11-23

  it('seeds a started week from the real Sunday before it and uses real load for past days', () => {
    const h = history(today)
    h.find((p) => p.date === '2026-11-22')!.ctl = 85
    h.find((p) => p.date === '2026-11-23')!.load = 150
    const f = buildWeekForm({
      weekStart: '2026-11-23',
      today,
      history: h,
      sessions: [run(1, '2026-11-23', 60), run(2, '2026-11-27', 60)],
      planWindow: plan,
      outlineLoadByWeek: new Map(),
    })
    expect(f.seed).toEqual({ ctl: 85, atl: 80 })
    expect(f.seedBasis).toBe('actual')
    expect(f.loadByDate).toEqual({ '2026-11-23': 150, '2026-11-24': 80 })
    expect(f.outlineLoad).toBeNull()
  })

  it('projects a future week through the weeks in between instead of reusing today', () => {
    const empty = buildWeekForm({
      weekStart: '2026-12-14',
      today,
      history: history(today),
      sessions: [],
      planWindow: plan,
      outlineLoadByWeek: new Map(),
    })
    // Nothing planned in between: fatigue drains, form rises well above today's 0.
    expect(empty.seedBasis).toBe('projected')
    expect(empty.seed!.ctl - empty.seed!.atl).toBeGreaterThan(20)

    const outline = outlineWeekLoads(plan.startDate, [
      { weekNumber: 6, targetLoad: 840 },
      { weekNumber: 7, targetLoad: 840 },
      { weekNumber: 8, targetLoad: 840 },
    ], 0.67) // ≈ 563 load a week ≈ 80 a day
    const withOutline = buildWeekForm({
      weekStart: '2026-12-14',
      today,
      history: history(today),
      sessions: [],
      planWindow: plan,
      outlineLoadByWeek: outline,
    })
    // The remaining days of this week are empty (it has no sessions → its outline isn't there either),
    // then two outline weeks at ~80/day pull form back toward neutral.
    expect(Math.abs(withOutline.seed!.ctl - withOutline.seed!.atl)).toBeLessThan(8)
    expect(withOutline.outlineLoad).toBe(Math.round(840 * 0.67))
    expect(Object.keys(withOutline.dayBasis)).toHaveLength(7)
    expect(Object.values(withOutline.dayBasis).every((b) => b === 'outline')).toBe(true)
  })

  it('never uses the outline for a week that already has sessions', () => {
    const f = buildWeekForm({
      weekStart: '2026-11-30',
      today,
      history: history(today),
      sessions: [run(1, '2026-12-01', 60)],
      planWindow: plan,
      outlineLoadByWeek: outlineWeekLoads(plan.startDate, [{ weekNumber: 6, targetLoad: 840 }], 1),
    })
    expect(f.outlineLoad).toBeNull()
    expect(f.loadByDate).toEqual({})
  })

  it('returns no seed without history', () => {
    const f = buildWeekForm({ weekStart: '2026-11-30', today, history: [], sessions: [], planWindow: plan, outlineLoadByWeek: new Map() })
    expect(f.seed).toBeNull()
  })
})

describe('projectRaceFitness with an outline', () => {
  it('uses the outline target for empty plan weeks instead of rhythm', () => {
    const daily = new Map(history('2026-11-25').map((p) => [p.date, p.load]))
    const r = projectRaceFitness({
      seed: { date: '2026-11-25', ctl: 80, atl: 80 },
      endDate: '2027-01-03',
      dailyLoad: daily,
      planWindow: plan,
      outlineLoadByWeek: outlineWeekLoads(plan.startDate, [{ weekNumber: 6, targetLoad: 1400 }], 1),
    })
    expect(r.outlineDays).toBe(7)
    expect(r.basis).toBe('mixed')
    const wk6 = r.points.find((p) => p.date === '2026-11-30')!
    expect(wk6.load).toBe(200)
  })
})
