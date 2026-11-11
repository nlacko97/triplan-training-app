import { describe, expect, it } from 'vitest'
import { plannedLoadByDay, projectRaceFitness, rhythmDailyLoad, projectionBasisLabel } from '../../server/services/insights/projection'

const daily = (from: string, days: number, load: number) => {
  const m = new Map<string, number>()
  const d = new Date(`${from}T00:00:00Z`)
  for (let i = 0; i < days; i++) {
    m.set(new Date(d.getTime() + i * 86_400_000).toISOString().slice(0, 10), load)
  }
  return m
}

describe('projectRaceFitness', () => {
  const seed = { date: '2026-11-09', ctl: 80, atl: 85 }
  const history = daily('2026-10-13', 28, 80) // 28 days ending 2026-11-09

  it('falls back to current rhythm when the plan has empty future weeks', () => {
    const r = projectRaceFitness({
      seed,
      endDate: '2027-07-11',
      dailyLoad: history,
      plannedLoadByDay: plannedLoadByDay([{ scheduledDate: '2026-11-10', type: 'run', durationMin: 60 }], 1),
      planWindow: { startDate: '2026-11-02', endDate: '2027-07-11' },
      race: { date: '2027-07-11', priority: 'A' },
    })
    expect(r.basis).toBe('mixed')
    expect(r.planUntil).toBe('2026-11-15') // only the current Monday-week is planned
    const raceDay = r.points[r.points.length - 1]!
    // Rhythm of 80/day holds CTL near 80 (tapered slightly), never decays to 0.
    expect(raceDay.ctl).toBeGreaterThan(65)
    expect(raceDay.ctl).toBeLessThan(85)
    expect(projectionBasisLabel(r)).toMatch(/plan, then/i)
  })

  it('uses only rhythm without a plan', () => {
    const r = projectRaceFitness({ seed, endDate: '2026-12-31', dailyLoad: history })
    expect(r.basis).toBe('rhythm')
    expect(r.planDays).toBe(0)
    expect(r.rhythmDailyLoad).toBe(80)
  })

  it('uses the plan where every week has sessions, including its rest days', () => {
    const sessions = []
    for (let i = 1; i <= 13; i++) {
      const d = new Date(Date.UTC(2026, 10, 9 + i)).toISOString().slice(0, 10)
      if (i % 7 !== 0) sessions.push({ scheduledDate: d, type: 'bike', durationMin: 100 })
    }
    const r = projectRaceFitness({
      seed,
      endDate: '2026-11-22',
      dailyLoad: history,
      plannedLoadByDay: plannedLoadByDay(sessions, 1),
      planWindow: { startDate: '2026-11-02', endDate: '2026-12-31' },
    })
    expect(r.basis).toBe('plan')
    expect(r.points).toHaveLength(13)
    expect(r.points.find((p) => p.date === '2026-11-16')!.load).toBe(0) // planned rest day
  })

  it('averages rhythm over the window, counting days without training as 0', () => {
    const m = new Map([['2026-11-09', 280]])
    expect(rhythmDailyLoad(m, '2026-11-09')).toBe(10)
  })
})
