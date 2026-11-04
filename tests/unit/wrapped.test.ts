import { describe, it, expect } from 'vitest'
import { computeWrapped, hourBucket, matchRace, pickPrs, type WrappedActivity, type WrappedInput } from '../../server/services/wrapped/compute'
import { storyFacts, templateStory, unsupportedNumbers } from '../../server/services/wrapped/story'
import { publicData } from '../../server/services/wrapped/service'
import { defaultShareOptions, normalizeShareOptions } from '~~/shared/schemas/wrapped'
import type { RecordCard } from '../../server/services/records/types'

let n = 0
function act(date: string, sport: string, over: Partial<WrappedActivity> = {}): WrappedActivity {
  n += 1
  const defaults: Record<string, Partial<WrappedActivity>> = {
    swim: { movingTimeSec: 2400, distanceM: 1500 },
    bike: { movingTimeSec: 5400, distanceM: 40_000, elevationGainM: 300 },
    run: { movingTimeSec: 3000, distanceM: 10_000, elevationGainM: 60 },
    strength: { movingTimeSec: 2700, distanceM: null },
  }
  return {
    externalId: `i${n}`,
    date,
    startTime: `${date}T07:30:00`,
    sport,
    title: `${sport} ${n}`,
    movingTimeSec: 3600,
    durationSec: 3600,
    elapsedTimeSec: null,
    distanceM: 0,
    elevationGainM: null,
    trainingLoad: 50,
    isRace: false,
    feel: null,
    ...defaults[sport],
    ...over,
  }
}
function addDays(iso: string, d: number) {
  const t = new Date(`${iso}T00:00:00Z`)
  t.setUTCDate(t.getUTCDate() + d)
  return t.toISOString().slice(0, 10)
}
/** A year of 4 sessions per week (swim, bike, run, strength), Mon 2026-01-05 onwards. */
function fullYear(): WrappedActivity[] {
  const out: WrappedActivity[] = []
  for (let w = 0; w < 50; w++) {
    const mon = addDays('2026-01-05', w * 7)
    out.push(act(mon, 'swim'), act(addDays(mon, 2), 'bike'), act(addDays(mon, 4), 'run'), act(addDays(mon, 5), 'strength'))
  }
  return out
}
const baseInput = (over: Partial<WrappedInput> = {}): WrappedInput => ({
  year: 2026,
  today: '2026-12-31',
  activities: fullYear(),
  races: [],
  fitness: [],
  records: [],
  ...over,
})
function ctlYear(): Array<{ date: string; ctl: number }> {
  const out: Array<{ date: string; ctl: number }> = []
  for (let i = 0; i < 300; i++) out.push({ date: addDays('2026-01-01', i), ctl: 30 + Math.sin(i / 40) * 20 + i / 10 })
  return out
}
const card = (over: Partial<RecordCard>): RecordCard => ({
  id: 'x', category: 'run', label: '5 km', unit: 'duration', better: 'lower',
  allTime: { value: 1500, date: '2026-05-01', activityId: 'i1', activityName: 'Run' },
  season: null, progression: [], badges: [], source: 'activity', ...over,
})

describe('computeWrapped: a full year', () => {
  const d = computeWrapped(baseInput({
    races: [{ name: 'Olympic', date: '2026-06-06', distance: 'olympic', location: 'Oradea' }],
    fitness: ctlYear(),
    records: [card({ id: 'run-5000' }), card({ id: 'bike', category: 'bike', unit: 'watts', better: 'higher', label: '20 min power', allTime: { value: 249.4, date: '2026-03-01', activityId: 'i2', activityName: null } })],
  }))
  it('adds up the totals', () => {
    expect(d.activityCount).toBe(200)
    expect(d.early).toBe(false)
    expect(d.totals!.sessions).toBe(200)
    expect(d.totals!.bySport.swim).toEqual({ hours: 33.3, km: 75, sessions: 50 })
    expect(d.totals!.bySport.bike!.km).toBe(2000)
    expect(d.totals!.elevationM).toBe(50 * 360)
    expect(d.totals!.activeDays).toBe(200)
    // 50 × (2400 + 5400 + 3000 + 2700) s
    expect(d.totals!.hours).toBe(Math.round((50 * 13_500) / 360) / 10)
  })
  it('finds the biggest week, longest days and consistency', () => {
    expect(d.biggestWeek!.sessions).toBe(4)
    expect(d.longest!.ride!.distanceKm).toBe(40)
    expect(d.longest!.swim!.externalId).toMatch(/^i/)
    expect(d.consistency).toMatchObject({ strongWeeks: 50, totalWeeks: 53, longestStreakWeeks: 50 })
    expect(d.consistency!.weeks).toHaveLength(53)
  })
  it('builds weekly CTL, a peak and PR text', () => {
    expect(d.fitness!.weekly.length).toBeGreaterThan(40)
    expect(d.fitness!.peakCtl).toBeGreaterThanOrEqual(d.fitness!.startCtl)
    expect(d.prs!.map((p) => p.valueText).sort()).toEqual(['249 W', '25:00'])
  })
  it('rhythm: morning favourite, weekday counted', () => {
    expect(d.rhythm!.hourBucket).toBe('morning')
    expect(d.rhythm!.byWeekday).toHaveLength(7)
  })
  it('fun facts only use true comparisons', () => {
    expect(d.fun!.length).toBeGreaterThan(0)
    expect(d.fun!.length).toBeLessThanOrEqual(3)
    const ch = d.fun!.find((f) => f.id === 'channel')
    expect(ch!.value).toBe(2.3) // 75 km / 33.3 km
  })
  it('never carries health data or notebook text', () => {
    const json = JSON.stringify(d).toLowerCase()
    for (const k of ['hrv', 'sleep', 'restinghr', 'weight', 'cycle', 'notebook', 'email']) expect(json).not.toContain(k)
  })
})

describe('computeWrapped: edge shapes', () => {
  it('a three-month new user is "early"-free but has no biggest-week-only sections', () => {
    const acts: WrappedActivity[] = []
    for (let w = 0; w < 12; w++) acts.push(act(addDays('2026-10-05', w * 7 - 70), 'run'), act(addDays('2026-10-07', w * 7 - 70), 'bike'))
    const d = computeWrapped(baseInput({ activities: acts.filter((a) => a.date >= '2026-01-01'), today: '2026-12-20' }))
    expect(d.totals!.sessions).toBe(acts.filter((a) => a.date >= '2026-01-01').length)
    expect(d.races).toBeUndefined()
    expect(d.prs).toBeUndefined()
    expect(d.fitness).toBeUndefined()
  })
  it('fewer than 10 activities is the "just starting" state with totals only', () => {
    const d = computeWrapped(baseInput({ activities: [act('2026-11-01', 'run'), act('2026-11-03', 'run')], today: '2026-11-04' }))
    expect(d.early).toBe(true)
    expect(d.totals!.sessions).toBe(2)
    expect(d.biggestWeek).toBeUndefined()
    expect(d.consistency).toBeUndefined()
    expect(d.fun).toBeUndefined()
  })
  it('no activities at all leaves every section out', () => {
    const d = computeWrapped(baseInput({ activities: [] }))
    expect(d).toEqual({ year: 2026, activityCount: 0, early: true })
  })
  it('swim-only year', () => {
    const acts = Array.from({ length: 40 }, (_, i) => act(addDays('2026-01-05', i * 7), 'swim'))
    const d = computeWrapped(baseInput({ activities: acts }))
    expect(Object.keys(d.totals!.bySport)).toEqual(['swim'])
    expect(d.longest!.ride).toBeUndefined()
    expect(d.longest!.run).toBeUndefined()
    expect(d.longest!.swim).toBeDefined()
    expect(d.totals!.elevationM).toBe(0)
  })
  it('no races: the races section is absent; a race outside the year is ignored', () => {
    const d = computeWrapped(baseInput({ races: [{ name: 'Next year', date: '2027-07-11', distance: 'ironman', location: null }] }))
    expect(d.races).toBeUndefined()
  })
  it('Garmin-only shape: g-ids, no isRace, fitness from a seeded series', () => {
    const acts = fullYear().map((a, i) => ({ ...a, externalId: `g${22_000_000_000 + i}`, isRace: null, rawSport: a.sport === 'bike' ? 'road_biking' : null }))
    const d = computeWrapped(baseInput({ activities: acts, fitness: ctlYear() }))
    expect(d.longest!.ride!.externalId).toMatch(/^g\d+$/)
    expect(d.fitness).toBeDefined()
  })
  it('lift-assisted ski days and transitions do not count', () => {
    const ski = act('2026-01-20', 'ski', { rawSport: 'AlpineSki', movingTimeSec: 18_000, elevationGainM: 8000 })
    const t = act('2026-06-06', 'other', { rawSport: 'Transition', movingTimeSec: 60 })
    const d = computeWrapped(baseInput({ activities: [...fullYear(), ski, t] }))
    expect(d.activityCount).toBe(200)
    expect(d.totals!.elevationM).toBe(18_000)
  })
  it('clips the year to today', () => {
    const d = computeWrapped(baseInput({ today: '2026-03-01' }))
    expect(d.activityCount).toBeLessThan(40)
  })
})

describe('races', () => {
  it('a multisport day is first start to last finish', () => {
    const day = '2026-08-30'
    const acts = [
      act(day, 'swim', { startTime: `${day}T11:30:21`, elapsedTimeSec: 2444 }),
      act(day, 'bike', { startTime: `${day}T12:19:04`, elapsedTimeSec: 10_766 }),
      act(day, 'run', { startTime: `${day}T15:26:43`, elapsedTimeSec: 7072 }),
    ]
    const r = matchRace({ name: 'Zell', date: day, distance: '70.3', location: null }, acts)
    expect(r.timeSec).toBe(21_254) // 5:54:14
  })
  it('a flagged race activity wins; none on the day gives no time', () => {
    const day = '2026-05-10'
    const a = act(day, 'run', { isRace: true, elapsedTimeSec: 6000 })
    expect(matchRace({ name: 'Half', date: day, distance: 'custom', location: null }, [a, act(day, 'strength')]).timeSec).toBe(6000)
    expect(matchRace({ name: 'x', date: day, distance: 'custom', location: null }, [])).toEqual({ timeSec: null, externalId: null })
  })
})

describe('helpers', () => {
  it('hour buckets', () => {
    expect([5, 8, 12, 15, 19, 23, 2].map(hourBucket)).toEqual(['early', 'morning', 'lunch', 'afternoon', 'evening', 'night', 'night'])
  })
  it('pickPrs keeps this year only and spreads across disciplines', () => {
    const cards = [
      card({ id: 'a', allTime: { value: 1, date: '2025-12-31', activityId: null, activityName: null } }),
      ...Array.from({ length: 8 }, (_, i) => card({ id: `run${i}`, allTime: { value: 1500 + i, date: `2026-0${1 + (i % 8)}-10`, activityId: `i${i}`, activityName: null } })),
      card({ id: 'swim1', category: 'swim', label: 'Longest swim', unit: 'distance', better: 'higher', allTime: { value: 4000, date: '2026-10-02', activityId: 'i9', activityName: null } }),
    ]
    const prs = pickPrs(cards, 2026)
    expect(prs).toHaveLength(6)
    expect(prs.some((p) => p.id === 'swim1')).toBe(true)
    expect(prs.every((p) => p.date.startsWith('2026'))).toBe(true)
  })
})

describe('story number check', () => {
  const d = computeWrapped(baseInput({ races: [{ name: 'Olympic', date: '2026-06-06', distance: 'olympic', location: null }], fitness: ctlYear() }))
  const facts = storyFacts(d)
  it('accepts numbers that are in the facts, rounded or not', () => {
    expect(unsupportedNumbers(`You trained ${Math.round(d.totals!.hours)} hours over ${d.totals!.sessions} sessions in 2026.`, facts, 2026)).toEqual([])
  })
  it('flags invented numbers', () => {
    expect(unsupportedNumbers('You rode 9,999 km and swam 77 times.', facts, 2026)).toEqual([9999, 77])
  })
  it('the template story passes its own check', () => {
    expect(unsupportedNumbers(templateStory(d), facts, 2026)).toEqual([])
  })
  it('the early template is short and honest', () => {
    const early = computeWrapped(baseInput({ activities: [act('2026-11-01', 'run')], today: '2026-11-04' }))
    expect(templateStory(early)).toMatch(/just starting/)
  })
  it('facts hold no ids and no titles', () => {
    expect(JSON.stringify(facts)).not.toMatch(/i\d{1,4}"|externalId|title/)
  })
})

describe('public view', () => {
  const d = computeWrapped(baseInput({
    races: [{ name: 'Olympic', date: '2026-06-06', distance: 'olympic', location: 'Oradea' }],
    fitness: ctlYear(),
    activities: [...fullYear(), act('2026-05-05', 'run', { feel: 1 })],
    records: [card({})],
  }))
  it('default options: everything but feel', () => {
    const o = defaultShareOptions()
    expect(o.feel).toBe(false)
    expect(o.totals && o.story && o.prs).toBe(true)
  })
  it('drops disabled sections and strips ids and titles', () => {
    const p = publicData(d, normalizeShareOptions({ prs: false, rhythm: false }))
    expect(p.prs).toBeUndefined()
    expect(p.rhythm).toBeUndefined()
    expect(p.feel).toBeUndefined()
    expect(p.totals).toBeDefined()
    expect(p.longest!.ride!.externalId).toBe('')
    expect(p.longest!.ride!.title).toBe('')
    expect(p.races![0]!.externalId).toBeNull()
    expect(JSON.stringify(p)).not.toMatch(/"i\d+"/)
  })
  it('normalizeShareOptions ignores junk', () => {
    expect(normalizeShareOptions({ totals: 'yes', bogus: true, feel: true }).totals).toBe(true)
    expect(normalizeShareOptions(null).feel).toBe(false)
  })
})
