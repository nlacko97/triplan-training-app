import { describe, it, expect } from 'vitest'
import {
  activityMarker,
  aggregateWeeks,
  buildSeason,
  foldSport,
  hrvStatusByDay,
  loadPerMinute,
  mondayOf,
  phaseBands,
  planSegments,
  plannedKey,
  plannedMarker,
  resolveRaces,
  seasonWindow,
  DEFAULT_LOAD_PER_MIN,
  type BuildSeasonInput,
} from '../../server/services/season/build'

/**
 * Season river aggregation — pure builder fed with synthetic rows.
 */

function addIso(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

const TODAY = '2026-10-07' // Wednesday
const plan = { id: 1, name: 'Block', startDate: '2026-09-07', endDate: '2026-11-29' } // Monday start

function baseInput(over: Partial<BuildSeasonInput> = {}): BuildSeasonInput {
  return {
    today: TODAY,
    plan,
    planWeeks: [
      { weekNumber: 1, phase: 'base', targetLoad: 480 },
      { weekNumber: 2, phase: 'base', targetLoad: 520 },
      { weekNumber: 3, phase: 'build', targetLoad: 560 },
      { weekNumber: 4, phase: 'recovery', targetLoad: 360 },
      { weekNumber: 5, phase: 'build', targetLoad: 600 },
    ],
    planned: [],
    races: [],
    planRaces: [],
    activities: [],
    wellness: [],
    ...over,
  }
}

describe('helpers', () => {
  it('mondayOf returns the ISO week start', () => {
    expect(mondayOf('2026-10-07')).toBe('2026-10-05')
    expect(mondayOf('2026-10-05')).toBe('2026-10-05')
    expect(mondayOf('2026-10-11')).toBe('2026-10-05') // Sunday
  })

  it('folds non-tri sports into other', () => {
    expect(foldSport('bike')).toBe('bike')
    expect(foldSport('ski')).toBe('other')
    expect(foldSport(null)).toBe('other')
  })

  it('load per minute falls back without history and is clamped', () => {
    expect(loadPerMinute([], TODAY)).toBe(DEFAULT_LOAD_PER_MIN)
    const acts = [{ externalId: 'a', date: '2026-10-01', sport: 'run', durationSec: 3600, trainingLoad: 60 }]
    expect(loadPerMinute(acts, TODAY)).toBe(1)
    const crazy = [{ externalId: 'a', date: '2026-10-01', sport: 'run', durationSec: 3600, trainingLoad: 1000 }]
    expect(loadPerMinute(crazy, TODAY)).toBe(2)
  })
})

describe('races + window', () => {
  const races = [
    { id: 1, name: 'Past A', raceDate: '2026-08-30', distance: '70.3' },
    { id: 2, name: 'Tune-up', raceDate: '2026-11-01', distance: 'olympic' },
    { id: 3, name: 'IM', raceDate: '2027-07-11', distance: 'full' },
    { id: 4, name: 'Later B', raceDate: '2027-09-01', distance: 'olympic' },
  ]

  it('targets the earliest upcoming A race of the plan', () => {
    const { target, races: out } = resolveRaces(
      races,
      [
        { raceId: 1, priority: 'A' },
        { raceId: 2, priority: 'B' },
        { raceId: 3, priority: 'A' },
      ],
      TODAY,
    )
    expect(target?.id).toBe(3)
    expect(out.find((r) => r.id === 4)?.priority).toBeNull()
    expect(out.filter((r) => r.isTarget)).toHaveLength(1)
  })

  it('falls back to the last upcoming race when no A race is planned', () => {
    expect(resolveRaces(races, [], TODAY).target?.id).toBe(4)
    expect(resolveRaces(races.slice(0, 1), [], TODAY).target).toBeNull()
  })

  it('starts at plan start or 12 weeks back, whichever is earlier', () => {
    const w = seasonWindow({ today: TODAY, plan, target: null })
    expect(w.start).toBe(addIso(TODAY, -84)) // plan started only 4 weeks ago
    const old = { ...plan, startDate: '2026-05-01' }
    expect(seasonWindow({ today: TODAY, plan: old, target: null }).start).toBe('2026-05-01')
    const ancient = { ...plan, startDate: '2024-01-01' }
    expect(seasonWindow({ today: TODAY, plan: ancient, target: null }).start).toBe(addIso(TODAY, -365))
  })

  it('ends at the target race (padded), else plan end / 4 weeks ahead', () => {
    const target = { id: 3, name: 'IM', date: '2027-07-11', distance: 'full', priority: 'A' as const, isTarget: true, isSelected: false }
    expect(seasonWindow({ today: TODAY, plan, target }).end).toBe('2027-07-14')
    expect(seasonWindow({ today: TODAY, plan, target: null }).end).toBe(plan.endDate)
    expect(seasonWindow({ today: TODAY, plan: null, target: null }).end).toBe(addIso(TODAY, 28))
  })
})

describe('phase bands', () => {
  it('collapses consecutive same-phase weeks into dated bands', () => {
    const bands = phaseBands(plan, baseInput().planWeeks)
    expect(bands.map((b) => [b.phase, b.fromWeek, b.toWeek])).toEqual([
      ['base', 1, 2],
      ['build', 3, 3],
      ['recovery', 4, 4],
      ['build', 5, 5],
    ])
    expect(bands[0]).toMatchObject({ start: '2026-09-07', end: '2026-09-20' })
  })

  it('is empty without a plan', () => {
    expect(phaseBands(null, baseInput().planWeeks)).toEqual([])
  })
})

describe('markers', () => {
  const p = (type: string, title: string, durationMin = 60) => ({
    sessionKey: 'k',
    weekNumber: 1,
    scheduledDate: '2026-10-10',
    type,
    title,
    durationMin,
  })
  it('flags tests and key sessions', () => {
    expect(plannedMarker(p('test', 'Something'))?.kind).toBe('test')
    expect(plannedMarker(p('bike', '20-min FTP test'))?.kind).toBe('test')
    expect(plannedMarker(p('brick', 'Bike + run'))?.kind).toBe('key')
    expect(plannedMarker(p('bike', 'Long ride', 240))?.kind).toBe('key')
    expect(plannedMarker(p('run', 'Easy run'))).toBeNull()
    expect(plannedMarker(p('rest', 'Rest test'))).toBeNull()
  })
  it('detects tests in synced activity titles', () => {
    expect(activityMarker({ externalId: 'x', date: TODAY, sport: 'swim', title: 'CSS test 400/200' })?.kind).toBe(
      'test',
    )
    expect(activityMarker({ externalId: 'x', date: TODAY, sport: 'run', title: 'Contest of wills' })).toBeNull()
  })
})

describe('hrvStatusByDay', () => {
  it('classifies the rolling mean against the prior baseline', () => {
    const wellness: BuildSeasonInput['wellness'] = []
    // 60 stable baseline days around 80 ms, then a week at 60 ms.
    for (let i = 0; i < 67; i++) {
      const date = addIso('2026-07-01', i)
      const hrv = i < 60 ? 80 + (i % 3) - 1 : 60
      wellness.push({ date, payload: { hrvRmssd: hrv } })
    }
    const lastDay = addIso('2026-07-01', 66)
    const res = hrvStatusByDay(wellness, '2026-07-01', lastDay)
    expect(res.get(lastDay)).toEqual({ hrv: 60, status: 'low' })
    expect(res.get(addIso('2026-07-01', 59))?.status).toBe('normal')
    // too little baseline early on → no status, but the value is still there
    expect(res.get('2026-07-02')).toEqual({ hrv: 80, status: null })
  })
})

describe('buildSeason', () => {
  const planned = [
    { sessionKey: 'mon_swim', weekNumber: 5, scheduledDate: '2026-10-05', type: 'swim', title: 'Swim', durationMin: 60 },
    { sessionKey: 'tue_rest', weekNumber: 5, scheduledDate: '2026-10-06', type: 'rest', title: 'Rest', durationMin: 30 },
    { sessionKey: 'thu_bike', weekNumber: 5, scheduledDate: '2026-10-08', type: 'bike', title: 'Bike', durationMin: 90 },
    { sessionKey: 'thu_run', weekNumber: 5, scheduledDate: '2026-10-08', type: 'run', title: 'Run', durationMin: 30 },
  ]
  const activities = [
    { externalId: 'a1', date: '2026-10-05', sport: 'swim', title: 'Pool', durationSec: 3600, trainingLoad: 50 },
    { externalId: 'a2', date: '2026-10-05', sport: 'ski', title: 'Skate ski', durationSec: 1800, trainingLoad: 30 },
    { externalId: 'a3', date: '2026-10-06', sport: 'run', title: 'Run', durationSec: 2700, trainingLoad: 45, ctl: 50, atl: 55 },
  ]

  const res = buildSeason(
    baseInput({
      planned,
      activities,
      matches: new Map([['mon_swim:5', 'a1']]),
      logs: new Map([['mon_swim:5', 'completed' as const]]),
    }),
  )
  const day = (d: string) => res.days.find((x) => x.date === d)!

  it('produces a dense day series over the window', () => {
    expect(res.days[0]!.date).toBe(res.start)
    expect(res.days[res.days.length - 1]!.date).toBe(res.end)
    const span = (Date.parse(res.end) - Date.parse(res.start)) / 86_400_000 + 1
    expect(res.days).toHaveLength(span)
  })

  it('sums planned minutes excluding rest and converts to load', () => {
    expect(day('2026-10-06').plannedMin).toBe(0)
    expect(day('2026-10-08').plannedMin).toBe(120)
    expect(day('2026-10-08').plannedLoad).toBe(Math.round(120 * res.fitness.loadPerMin))
  })

  it('stacks actual load and minutes by folded sport', () => {
    const d = day('2026-10-05')
    expect(d.load).toBe(80)
    expect(d.loadBySport).toMatchObject({ swim: 50, other: 30, bike: 0 })
    expect(d.minBySport).toMatchObject({ swim: 60, other: 30 })
  })

  it('uses intervals CTL anchors to today and projects beyond', () => {
    expect(day(TODAY).ctl).not.toBeNull()
    expect(day(TODAY).projected).toBe(false)
    expect(day('2026-10-06')).toMatchObject({ ctl: 50, atl: 55, tsb: -5 })
    const future = day('2026-10-20')
    expect(future.projected).toBe(true)
    expect(future.ctl).not.toBeNull()
    // Planned-load projection: rest-of-plan carries little load so CTL decays.
    expect(future.ctl!).toBeLessThan(50)
  })

  it('aggregates Monday-based weeks with plan week + phase', () => {
    const w = res.weeks.find((x) => x.weekStart === '2026-10-05')!
    expect(w.weekNumber).toBe(5)
    expect(w.phase).toBe('build')
    expect(w.targetMin).toBe(600)
    expect(w.plannedMin).toBe(180)
    expect(w.load).toBe(125)
    expect(w.loadBySport.run).toBe(45)
    expect(w.projected).toBe(true) // last day with CTL is in the future
    expect(res.weeks.reduce((s, x) => s + x.load, 0)).toBe(res.days.reduce((s, x) => s + x.load, 0))
  })

  it('carries reconciliation + log status onto planned sessions', () => {
    const s = res.planned.find((x) => x.key === 'mon_swim:5')!
    expect(s.externalId).toBe('a1')
    expect(s.status).toBe('completed')
    expect(res.activities.map((a) => a.externalId)).toEqual(['a1', 'a2', 'a3'])
  })

  it('weeks outside the plan have no phase', () => {
    const w = aggregateWeeks(res.days.slice(0, 7), plan, baseInput().planWeeks)
    expect(w[0]!.phase).toBeNull()
  })
})

describe('past plans + history + selected race', () => {
  const ms = (iso: string) => Date.parse(`${iso}T00:00:00Z`)
  const mk = (id: number, startDate: string, endDate: string, created: string) => ({
    id,
    startDate,
    endDate,
    createdAt: ms(created),
  })

  it('clips archived plans to where the next plan took over, newest wins', () => {
    // Mirrors the real data: a long plan re-planned several times.
    const all = [
      mk(1, '2026-01-26', '2026-08-30', '2026-05-20'),
      mk(2, '2026-05-25', '2026-08-30', '2026-05-22'),
      mk(3, '2026-06-01', '2026-08-30', '2026-05-26'),
      mk(4, '2026-06-08', '2026-08-30', '2026-06-01'),
      mk(5, '2026-06-01', '2026-08-30', '2026-06-02'),
      mk(6, '2026-10-26', '2027-07-11', '2026-10-28'),
    ]
    const segs = planSegments(all.slice(0, 5), all)
    expect(segs.map((s) => [s.id, s.startDate, s.endDate])).toEqual([
      [1, '2026-01-26', '2026-05-24'],
      [2, '2026-05-25', '2026-05-31'],
      [5, '2026-06-01', '2026-08-30'],
    ])
  })

  it('namespaces archived session keys', () => {
    expect(plannedKey({ sessionKey: 'mon_swim', weekNumber: 5 })).toBe('mon_swim:5')
    expect(plannedKey({ planId: 9, sessionKey: 'mon_swim', weekNumber: 5 })).toBe('p9:mon_swim:5')
  })

  it('widens the window for more history and for a picked past race', () => {
    const none = { today: TODAY, plan: null, target: null }
    expect(seasonWindow({ ...none, historyDays: 365 }).start).toBe(addIso(TODAY, -365))
    expect(seasonWindow({ ...none, historyDays: 5000 }).start).toBe(addIso(TODAY, -1095))
    const sel = { id: 9, name: 'Old', date: '2026-01-10', distance: 'olympic', priority: null, isTarget: false, isSelected: true }
    expect(seasonWindow({ ...none, selected: sel }).start).toBe(addIso('2026-01-10', -84))
  })

  it('labels past races from archived plans without making them the target', () => {
    const races = [
      { id: 1, name: 'Past A', raceDate: '2026-08-30', distance: '70.3' },
      { id: 2, name: 'Next', raceDate: '2027-03-01', distance: 'olympic' },
    ]
    const r = resolveRaces(races, [], TODAY, { pastPriorities: [{ raceId: 1, priority: 'A' }, { raceId: 2, priority: 'A' }], selectedId: 1 })
    expect(r.races.find((x) => x.id === 1)?.priority).toBe('A')
    expect(r.target?.id).toBe(2) // last upcoming; archived "A" doesn't promote it
    expect(r.selected?.id).toBe(1)
  })

  it('builds phases, week numbers, planned sessions and race-day fitness from a past plan', () => {
    const past = {
      plan: { id: 7, name: 'Old block', startDate: '2026-06-01', endDate: '2026-06-28' },
      weeks: [
        { weekNumber: 1, phase: 'build', targetLoad: 500 },
        { weekNumber: 2, phase: 'taper', targetLoad: 300 },
      ],
    }
    const res = buildSeason(
      baseInput({
        historyDays: 200,
        selectedRaceId: 1,
        races: [{ id: 1, name: 'June race', raceDate: '2026-06-20', distance: 'olympic' }],
        pastPlans: [past],
        planned: [{ planId: 7, sessionKey: 'mon_run', weekNumber: 1, scheduledDate: '2026-06-01', type: 'run', title: 'Run', durationMin: 45 }],
        logs: new Map([['p7:mon_run:1', 'completed' as const]]),
        activities: [{ externalId: 'x1', date: '2026-06-20', sport: 'run', title: 'Race', durationSec: 3000, trainingLoad: 80, ctl: 60, atl: 70 }],
      }),
    )
    expect(res.phases.some((p) => p.phase === 'build' && p.start === '2026-06-01')).toBe(true)
    expect(res.weeks.find((w) => w.weekStart === '2026-06-01')).toMatchObject({ weekNumber: 1, phase: 'build', targetMin: 500 })
    expect(res.planned.find((p) => p.key === 'p7:mon_run:1')).toMatchObject({ status: 'completed' })
    expect(res.selectedRace?.id).toBe(1)
    expect(res.fitness.selectedRaceCtl).toBe(60)
    expect(res.allRaces).toHaveLength(1)
  })
})
