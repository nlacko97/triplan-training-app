import { describe, expect, it } from 'vitest'
import {
  buildSundayContext,
  fmtDuration,
  foldPendingEdits,
  splitOpenDrafts,
  type OpenWeekDraft,
  type SundayInput,
} from '../../server/services/plan/sundayContext'
import { buildSundayEmail, keySessionLines, weekRangeLabel } from '../../server/services/plan/sundayEmail'
import { inSundayWindow, sundayOf } from '../../server/services/plan/sundayReplan'

type Review = NonNullable<SundayInput['review']>

function review(over: Partial<Review> & { planned?: number; actual?: number } = {}): Review {
  const { planned = 660, actual = 660, ...rest } = over
  return {
    volume: {
      targetMin: planned,
      plannedMin: planned,
      plannedDueMin: planned,
      actualMin: actual,
      compliancePct: planned ? Math.round((actual / planned) * 100) : null,
      plannedLoad: 0,
      actualLoad: 0,
      loadCompliancePct: null,
    },
    sessions: [],
    rpe: { mismatches: [], avgEasyRpe: null, avgKeyRpe: null },
    fatigue: {
      ctlStart: null, ctlEnd: null, atlStart: null, atlEnd: null, tsbStart: null, tsbEnd: null,
      atlChangePct: null, hrvStatus: 'unknown', hrvDeltaPct: null, restingHrStatus: 'unknown',
      readinessScore: null, status: 'balanced',
    },
    intensity: { zoneMinutes: 0, actual: null, actualModel: 'unknown', planned: null, plannedModel: 'unknown', easyCreepSessions: 0 },
    ...rest,
  } as Review
}

const base = {
  reviewWeek: 2,
  nextWeek: 3,
  nextWeekStart: '2026-11-09',
  nextWeekEnd: '2026-11-15',
  debriefs: [],
  notes: [],
}

const session = (over: Record<string, unknown>) =>
  ({
    sessionId: 1, sessionKey: 'k', date: '2026-11-05', dayOfWeek: 4, type: 'bike', title: 'Bike intervals',
    category: 'intensity', isKey: true, intent: 'hard', plannedRpe: null, plannedMin: 75, actualMin: null,
    status: 'completed', source: 'match', matchStatus: null, workoutIds: [], actualRpe: null, zones: null,
    intensityCreep: false, ...over,
  }) as Review['sessions'][number]

describe('buildSundayContext', () => {
  it('good week: builds on it, no cut', () => {
    const r = buildSundayContext({ ...base, review: review({ planned: 660, actual: 650 }) })
    expect(r.context).toContain('Last week: 10 h 50 of 11 h planned (98%).')
    expect(r.context).not.toMatch(/Cut intensity|Hold next week|Missed/)
    expect(r.why).toEqual(["You did 98% of last week's plan, so next week builds on it."])
  })

  it('missed key session: names it, caps the load and warns about stacking', () => {
    const r = buildSundayContext({
      ...base,
      review: review({ planned: 660, actual: 552, sessions: [session({ status: 'missed' })] }),
    })
    expect(r.context).toContain('Last week: 9 h 12 of 11 h planned (84%).')
    expect(r.context).toContain('Missed: Thursday bike intervals.')
    expect(r.context).toContain('no more than +10%')
    expect(r.context).toContain('do not stack it')
    expect(r.why[0]).toBe("You did 84% of last week, missing Thursday's intervals.")
    expect(r.why.length).toBeLessThanOrEqual(4)
  })

  it('low compliance holds the load at last week\'s actual', () => {
    const r = buildSundayContext({ ...base, review: review({ planned: 600, actual: 300 }) })
    expect(r.context).toContain("Hold next week's load at last week's actual (5 h)")
  })

  it('sick week: passes the note through and says so in the why lines', () => {
    const r = buildSundayContext({
      ...base,
      review: review({ planned: 600, actual: 120 }),
      notes: [{ kind: 'constraint', title: 'Stomach virus', body: 'Easy return only, no intensity before Thursday', expiresAt: '2026-11-12' }],
    })
    expect(r.context).toContain('Athlete notes: Stomach virus (until 2026-11-12): Easy return only, no intensity before Thursday.')
    expect(r.context).toContain('Hold next week')
    expect(r.why.some((w) => w.includes('Stomach virus') && w.includes('12 Nov'))).toBe(true)
  })

  it('high-RPE week: cuts intensity, keeps volume, moves intensity off the day after the long run', () => {
    const r = buildSundayContext({
      ...base,
      review: review({
        planned: 660,
        actual: 660,
        rpe: {
          mismatches: [{ sessionKey: 'k', title: 'Long run', date: '2026-11-08', kind: 'easy_too_hard', plannedRpe: 3, actualRpe: 8 }],
          avgEasyRpe: null,
          avgKeyRpe: null,
        },
      }),
    })
    expect(r.context).toContain('Long run felt RPE 8 (planned easy).')
    expect(r.context).toContain('Cut intensity, keep volume')
    expect(r.context).toContain('day after the long run')
    expect(r.why.some((w) => w.includes('felt harder than planned'))).toBe(true)
  })

  it('overreaching fatigue cuts intensity too', () => {
    const rv = review()
    rv.fatigue.status = 'overreaching'
    const r = buildSundayContext({ ...base, review: rv })
    expect(r.context).toContain('Fatigue status: overreaching.')
    expect(r.context).toContain('Cut intensity, keep volume')
    expect(r.why).toContain('You are carrying a lot of fatigue, so next week cuts intensity and keeps the time.')
  })

  it('athlete debrief words reach the context', () => {
    const r = buildSundayContext({
      ...base,
      review: review(),
      debriefs: [{ date: '2026-11-06', sport: 'Run', rpe: 9, note: 'legs were dead from km 3' }],
    })
    expect(r.context).toContain('Athlete feedback, Friday run: RPE 9, "legs were dead from km 3".')
  })

  it('empty week: neutral context and the as-planned line', () => {
    const r = buildSundayContext({ ...base, review: null })
    expect(r.why).toEqual(["Here's next week as planned."])
    expect(r.context).toBe('No data from last week. Plan next week as outlined.')
    const r2 = buildSundayContext({ ...base, review: review({ planned: 0, actual: 0 }) })
    expect(r2.why).toEqual(["Here's next week as planned."])
  })

  it('is deterministic', () => {
    const input = { ...base, review: review({ planned: 660, actual: 552, sessions: [session({ status: 'missed' })] }) }
    expect(buildSundayContext(input)).toEqual(buildSundayContext(input))
  })
})

describe('fmtDuration', () => {
  it('formats', () => {
    expect(fmtDuration(552)).toBe('9 h 12')
    expect(fmtDuration(600)).toBe('10 h')
    expect(fmtDuration(45)).toBe('45 min')
  })
})

describe('sunday email', () => {
  const sessions = [
    { date: '2026-11-16', type: 'swim', title: 'Easy swim', durationMin: 45, intent: 'easy' },
    { date: '2026-11-17', type: 'run', title: 'Track 6×1k', durationMin: 60, intent: 'hard' },
    { date: '2026-11-18', type: 'strength', title: 'Gym A', durationMin: 40, intent: 'moderate' },
    { date: '2026-11-21', type: 'bike', title: 'Long ride', durationMin: 210, intent: 'easy' },
    { date: '2026-11-22', type: 'run', title: 'Long run', durationMin: 90, intent: 'easy' },
  ]
  it('picks hard sessions and the longest ones, in date order', () => {
    expect(keySessionLines(sessions)).toEqual([
      'Mon · swim · 45′ · Easy swim',
      'Tue · run · 60′ · Track 6×1k',
      'Sat · bike · 210′ · Long ride',
      'Sun · run · 90′ · Long run',
    ])
  })
  it('formats the range, subject and link', () => {
    expect(weekRangeLabel('2026-11-16', '2026-11-22')).toBe('16–22 Nov')
    expect(weekRangeLabel('2026-12-28', '2027-01-03')).toBe('28 Dec – 3 Jan')
    const m = buildSundayEmail({ weekStart: '2026-11-16', weekEnd: '2026-11-22', nextWeek: 4, why: ['A <b>'], kind: 'draft', sessions })
    expect(m.subject).toBe('Next week is ready: 16–22 Nov')
    expect(m.href).toBe('/plan?week=4')
    expect(m.html).toContain('Review next week')
    expect(m.html).toContain('A &lt;b&gt;')
    const r = buildSundayEmail({ weekStart: '2026-11-16', weekEnd: '2026-11-22', nextWeek: 4, why: ['x'], kind: 'review', sessions: [] })
    expect(r.subject).toBe('Your week in review')
    expect(r.href).toBe('/plan')
  })
})

describe('inSundayWindow', () => {
  it('is Sunday 18:00–23:59 in the athlete zone', () => {
    // 2026-11-08 is a Sunday. Bucharest is UTC+2 in November.
    expect(inSundayWindow('Europe/Bucharest', new Date('2026-11-08T15:59:00Z'))).toBe(false) // 17:59
    expect(inSundayWindow('Europe/Bucharest', new Date('2026-11-08T16:00:00Z'))).toBe(true) // 18:00
    expect(inSundayWindow('Europe/Bucharest', new Date('2026-11-08T21:59:00Z'))).toBe(true) // 23:59
    expect(inSundayWindow('Europe/Bucharest', new Date('2026-11-08T22:00:00Z'))).toBe(false) // Monday 00:00
    expect(inSundayWindow('Europe/Bucharest', new Date('2026-11-07T17:00:00Z'))).toBe(false) // Saturday
  })
  it('finds the Sunday of a forced run', () => {
    expect(sundayOf('2026-11-04')).toBe('2026-11-08')
    expect(sundayOf('2026-11-08')).toBe('2026-11-08')
  })
})

describe('open drafts for next week', () => {
  const edit = (id: number, createdAt: string, title = 'Track 5×1k', date = '2026-12-22'): OpenWeekDraft => ({
    id,
    kind: 'edit',
    createdAt,
    sessions: [{ date, type: 'run', title, durationMin: 60, workoutText: '- 15m Z2 Pace\n\n5x\n- 1km 98-102% Pace' }],
  })
  const week = (id: number, createdAt: string): OpenWeekDraft => ({ id, kind: 'week', createdAt, sessions: [] })

  it('a session edit is not "next week is waiting"; a whole-week draft is', () => {
    expect(splitOpenDrafts([edit(54, '2026-12-17T10:00:00Z'), edit(55, '2026-12-18T09:00:00Z')]).week).toBeNull()
    const both = splitOpenDrafts([edit(55, '2026-12-18T09:00:00Z'), week(50, '2026-12-13T18:00:00Z'), week(51, '2026-12-14T18:00:00Z')])
    expect(both.week?.id).toBe(51)
    expect(both.edits.map((e) => e.id)).toEqual([55])
    expect(splitOpenDrafts([edit(55, '2026-12-18T09:00:00Z'), edit(54, '2026-12-17T10:00:00Z')]).edits.map((e) => e.id)).toEqual([54, 55])
  })

  it('folds pending edits into the fill context first and tells the athlete the draft replaces them', () => {
    const built = buildSundayContext({ ...base, review: review({ planned: 600, actual: 590 }) })
    expect(foldPendingEdits(built, [])).toBe(built)
    const one = foldPendingEdits(built, [edit(54, '2026-12-17T10:00:00Z')])
    expect(one.context.startsWith('Session changes the athlete already asked for')).toBe(true)
    expect(one.context).toContain('Tuesday 2026-12-22 run "Track 5×1k" 60 min: - 15m Z2 Pace 5x - 1km 98-102% Pace')
    expect(one.context.endsWith(built.context)).toBe(true)
    expect(one.why[0]).toBe('Your pending change to “Track 5×1k” (Tue 22 Dec) went into this draft, which replaces it. Check that day before you accept.')
    expect(one.why.slice(1)).toEqual(built.why.slice(0, 3))
    const two = foldPendingEdits(built, [edit(54, '2026-12-17T10:00:00Z'), edit(55, '2026-12-18T09:00:00Z', 'Long ride', '2026-12-26')])
    expect(two.why[0]).toMatch(/ and 1 more went into this draft, which replaces them\. Check those days/)
    expect(two.why.length).toBeLessThanOrEqual(4)
  })

  it('emails "Next week is ready" only for a real week draft', () => {
    const base = { weekStart: '2026-12-21', weekEnd: '2026-12-27', nextWeek: 9, why: ['x'], sessions: [] }
    expect(buildSundayEmail({ ...base, kind: 'review' }).subject).toBe('Your week in review')
    expect(buildSundayEmail({ ...base, kind: 'pending' }).subject).toMatch(/^Next week is ready/)
  })
})
