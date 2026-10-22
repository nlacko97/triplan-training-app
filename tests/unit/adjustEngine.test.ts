import { describe, it, expect } from 'vitest'
import {
  assessReadiness,
  classifyIntensity,
  pickKeySession,
  proposalId,
  z2Target,
  RULES,
  type EngineInput,
} from '../../server/services/adjust/engine'
import { evaluateActions } from '../../server/services/coach/policy'
import type { PlanSlice, PlanSliceSession, PlanSliceWeek } from '../../server/services/coach/types'
import { computeReadinessDetail, type ReadinessDetail, type ReadinessInput } from '~~/shared/readiness'

/**
 * Readiness adjustment engine. Week under test: Mon 2026-10-05 … Sun 2026-10-11,
 * today = Tue 2026-10-06.
 */

const TODAY = '2026-10-06'

function sess(id: number, date: string, o: Partial<PlanSliceSession> = {}): PlanSliceSession {
  const js = new Date(`${date}T00:00:00Z`).getUTCDay()
  return {
    id,
    sessionKey: `k_${id}`,
    weekNumber: 2,
    dayOfWeek: js === 0 ? 7 : js,
    scheduledDate: date,
    type: 'run',
    title: 'Easy run',
    description: null,
    durationMin: 45,
    target: { zone: 'Z2' },
    source: 'plan',
    overridden: false,
    baselineDurationMin: o.durationMin ?? 45,
    ...o,
  }
}

function makeSlice(
  sessions: PlanSliceSession[],
  o: { phase?: PlanSliceWeek['phase']; raceWeek?: boolean } = {},
): PlanSlice {
  const w1: PlanSliceWeek = {
    weekNumber: 1,
    phase: 'build',
    targetMinutes: null,
    focus: null,
    isRaceWeek: false,
    weekStartDate: '2026-09-28',
    sessions: [],
  }
  const w2: PlanSliceWeek = {
    weekNumber: 2,
    phase: o.phase ?? 'build',
    targetMinutes: null,
    focus: null,
    isRaceWeek: o.raceWeek ?? false,
    weekStartDate: '2026-10-05',
    sessions: [...sessions].sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate)),
  }
  return {
    planId: 1,
    startDate: '2026-09-28',
    endDate: '2026-12-27',
    weeksCount: 13,
    weeks: [w1, w2],
    raceWeeks: new Set(o.raceWeek ? [2] : []),
  }
}

/** Hand-built readiness detail (fresh, today). */
function readiness(
  o: {
    hrvDelta?: number | null
    hrvZ?: number
    hrvStatus?: 'below' | 'normal' | 'above'
    hrvLatestZ?: number | null
    rhrDelta?: number | null
    rhrZ?: number
    rhrStatus?: 'below' | 'normal' | 'above'
    rhrLatest?: number | null
    sleepSec?: number | null
    sleepScore?: number | null
    daysStale?: number
  } = {},
): ReadinessDetail {
  const hrvBase = 60
  const rhrBase = 50
  const hrvDelta = o.hrvDelta === undefined ? 0 : o.hrvDelta
  const rhrDelta = o.rhrDelta === undefined ? 0 : o.rhrDelta
  const daysStale = o.daysStale ?? 0
  return {
    score: 60,
    asOfDate: daysStale ? addDays(TODAY, -daysStale) : TODAY,
    isStale: daysStale > 0,
    daysStale,
    source: 'computed',
    components: {
      hrv: {
        latest: hrvDelta === null ? null : hrvBase * (1 + hrvDelta / 100),
        rollingMean: hrvDelta === null ? null : hrvBase * (1 + hrvDelta / 100),
        baselineMean: hrvDelta === null ? null : hrvBase,
        baselineSd: 6,
        normalLow: 55.5,
        normalHigh: 64.5,
        rollingZ: o.hrvZ ?? (hrvDelta === null ? null : (hrvBase * hrvDelta) / 100 / 6),
        latestZ: o.hrvLatestZ ?? null,
        deltaPct: hrvDelta,
        status: o.hrvStatus ?? (hrvDelta === null ? 'unknown' : hrvDelta <= -7.5 ? 'below' : 'normal'),
        subscore: 0.6,
        baselinePoints: hrvDelta === null ? 3 : 50,
      },
      restingHr: {
        latest: o.rhrLatest ?? (rhrDelta === null ? null : rhrBase * (1 + rhrDelta / 100)),
        rollingMean: rhrDelta === null ? null : rhrBase * (1 + rhrDelta / 100),
        baselineMean: rhrDelta === null ? null : rhrBase,
        baselineSd: 2,
        normalLow: 48.5,
        normalHigh: 51.5,
        rollingZ: o.rhrZ ?? (rhrDelta === null ? null : (rhrBase * rhrDelta) / 100 / 2),
        latestZ: null,
        deltaPct: rhrDelta,
        status: o.rhrStatus ?? (rhrDelta === null ? 'unknown' : rhrDelta >= 3.5 ? 'above' : 'normal'),
        subscore: 0.6,
        baselinePoints: 50,
      },
      sleep: {
        sleepScore: o.sleepScore ?? null,
        sleepDurationSec: o.sleepSec === undefined ? 7.5 * 3600 : o.sleepSec,
        subscore: 0.9,
      },
    },
  }
}

function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

function input(o: Partial<EngineInput> = {}): EngineInput {
  return {
    todayIso: TODAY,
    readiness: readiness(),
    fitness: { ctl: 60, atl: 65, tsb: -5, ctl7dAgo: 58 },
    rpe: [],
    checkin: null,
    slice: makeSlice([]),
    doneSessionIds: [],
    ...o,
  }
}

const vo2 = (id = 10, date = TODAY, o: Partial<PlanSliceSession> = {}) =>
  sess(id, date, {
    title: 'VO2max intervals 5×4′',
    durationMin: 60,
    target: { zone: 'Z5', intervals: '5×4′ @ Z5' },
    ...o,
  })

/* ─────────────────────────── Classification ────────────────────────────── */

describe('classifyIntensity', () => {
  it('flags interval/threshold/tempo/VO2 work as hard', () => {
    for (const title of ['Threshold 3×10′', 'VO2max 5×3′', 'Tempo run', 'Sweet spot 2×20', 'Race pace brick', 'CSS 10×100']) {
      expect(classifyIntensity({ type: 'run', title, durationMin: 60, target: {} }).intensity).toBe('hard')
    }
  })

  it('uses the zone, target RPE and %FTP when the title is generic', () => {
    expect(classifyIntensity({ type: 'bike', title: 'Ride', durationMin: 60, target: { zone: 'Z3-Z4' } }).intensity).toBe('hard')
    expect(classifyIntensity({ type: 'bike', title: 'Ride', durationMin: 60, target: { rpe: 8 } }).intensity).toBe('hard')
    expect(classifyIntensity({ type: 'bike', title: 'Ride', durationMin: 60, target: { power: '95-105% FTP' } }).intensity).toBe('hard')
    expect(classifyIntensity({ type: 'bike', title: 'Ride', durationMin: 60, target: { power: '65-75% FTP' } }).intensity).toBe('easy')
  })

  it('counts ≥6 min of Z4+ structure as hard but ignores strides', () => {
    const strides = {
      structure: {
        blocks: [
          { kind: 'main' as const, durationMin: 40, target: { zone: 'Z2' } },
          { kind: 'set' as const, durationMin: 4, reps: { count: 6, steps: [{ durationMin: 0.33, target: { zone: 'Z5' } }, { durationMin: 0.33, target: { zone: 'Z1' } }] } },
        ],
      },
    }
    expect(classifyIntensity({ type: 'run', title: 'Easy run + strides', durationMin: 50, target: strides }).intensity).toBe('easy')
    const reps = {
      structure: {
        blocks: [{ kind: 'set' as const, durationMin: 24, reps: { count: 4, steps: [{ durationMin: 4, target: { zone: 'Z4' } }, { durationMin: 2, target: { zone: 'Z1' } }] } }],
      },
    }
    expect(classifyIntensity({ type: 'run', title: 'Run', durationMin: 50, target: reps }).intensity).toBe('hard')
  })

  it('marks long sessions by sport duration or title', () => {
    expect(classifyIntensity({ type: 'run', title: 'Run', durationMin: 95, target: {} }).isLong).toBe(true)
    expect(classifyIntensity({ type: 'bike', title: 'Ride', durationMin: 120, target: {} }).isLong).toBe(false)
    expect(classifyIntensity({ type: 'bike', title: 'Long ride', durationMin: 120, target: {} }).isLong).toBe(true)
  })

  it('treats tests as hard, strength as moderate, rest as rest', () => {
    expect(classifyIntensity({ type: 'test', title: 'FTP', durationMin: 60, target: {} }).intensity).toBe('hard')
    expect(classifyIntensity({ type: 'strength', title: 'Gym', durationMin: 45, target: {} }).intensity).toBe('moderate')
    expect(classifyIntensity({ type: 'rest', title: 'Rest', durationMin: 0, target: {} }).intensity).toBe('rest')
  })
})

describe('pickKeySession', () => {
  it('prefers hard over long over duration, skipping done and rest', () => {
    const s = assessReadiness(
      input({
        slice: makeSlice([
          sess(1, TODAY, { type: 'swim', title: 'Easy swim', durationMin: 90 }),
          vo2(2, TODAY, { durationMin: 45 }),
          sess(3, TODAY, { type: 'rest', title: 'Rest', durationMin: 0 }),
        ]),
      }),
    ).todaySessions
    expect(pickKeySession(s)?.id).toBe(2)
    expect(pickKeySession(s.map((x) => (x.id === 2 ? { ...x, done: true } : x)))?.id).toBe(1)
  })
})

/* ─────────────────────────── Signals → status ──────────────────────────── */

describe('status classification', () => {
  it('green when everything is on baseline', () => {
    const a = assessReadiness(input({ slice: makeSlice([vo2()]) }))
    expect(a.status).toBe('green')
    expect(a.points).toBe(0)
    expect(a.proposal.kind).toBe('none')
    expect(a.proposal.headline).toBe('Execute as written')
    expect(a.whyLine).toContain('HRV')
  })

  it('a single mild flag stays green', () => {
    const a = assessReadiness(input({ readiness: readiness({ sleepSec: 5.5 * 3600 }) }))
    expect(a.points).toBe(1)
    expect(a.status).toBe('green')
  })

  it('amber with HRV −14% and TSB −22 — rationale carries the numbers', () => {
    const a = assessReadiness(
      input({
        readiness: readiness({ hrvDelta: -14, hrvZ: -1.4 }),
        fitness: { ctl: 64, atl: 86, tsb: -22, ctl7dAgo: 60 },
        rpe: [{ date: '2026-10-05', rpe: 8, label: 'Threshold run', source: 'activity' }],
      }),
    )
    expect(a.status).toBe('amber')
    expect(a.whyLine).toBe('HRV −14% vs 60-day baseline · TSB −22 · RPE 8 yesterday')
    const hrv = a.rationale.find((r) => r.key === 'hrv')!
    expect(hrv.level).toBe('amber')
    expect(hrv.text).toContain('52 ms')
    expect(hrv.text).toContain('60 ms')
    expect(a.rationale.find((r) => r.key === 'tsb')!.text).toContain('CTL 64, ATL 86')
    expect(a.rationale.find((r) => r.key === 'rpe')!.text).toContain('Threshold run')
    expect(a.metrics.tsb).toBe(-22)
    expect(a.metrics.rpeYesterday).toBe(8)
  })

  it('red when HRV is well below AND resting HR is up', () => {
    const a = assessReadiness(input({ readiness: readiness({ hrvDelta: -18, rhrDelta: 5 }) }))
    expect(a.rationale.find((r) => r.key === 'hrv')!.level).toBe('red')
    expect(a.rationale.find((r) => r.key === 'rhr')!.level).toBe('amber')
    expect(a.status).toBe('red')
  })

  it('red on accumulated points (≥5) even without corroborated physiology', () => {
    const a = assessReadiness(
      input({
        readiness: readiness({ hrvDelta: -8, sleepSec: 5 * 3600 }),
        fitness: { ctl: 50, atl: 85, tsb: -35, ctl7dAgo: 40 },
        rpe: [{ date: '2026-10-05', rpe: 9, label: null, source: 'log' }],
      }),
    )
    // hrv 1 + sleep 1 + tsb 2 + ramp 1 + rpe 1 = 6
    expect(a.points).toBe(6)
    expect(a.status).toBe('red')
  })

  it('TSB red needs both an absolute and CTL-relative dip (or ≤ −40)', () => {
    const big = assessReadiness(input({ fitness: { ctl: 120, atl: 152, tsb: -32, ctl7dAgo: 118 } }))
    expect(big.rationale.find((r) => r.key === 'tsb')!.level).toBe('amber')
    const small = assessReadiness(input({ fitness: { ctl: 50, atl: 82, tsb: -32, ctl7dAgo: 48 } }))
    expect(small.rationale.find((r) => r.key === 'tsb')!.level).toBe('red')
    const deep = assessReadiness(input({ fitness: { ctl: 150, atl: 191, tsb: -41, ctl7dAgo: 148 } }))
    expect(deep.rationale.find((r) => r.key === 'tsb')!.level).toBe('red')
  })

  it('flags a fast CTL ramp', () => {
    const a = assessReadiness(input({ fitness: { ctl: 70, atl: 72, tsb: -2, ctl7dAgo: 60 } }))
    const ramp = a.rationale.find((r) => r.key === 'ramp')!
    expect(ramp.level).toBe('amber')
    expect(ramp.text).toContain('+10.0')
  })

  it('RPE: only the 3 days before today count, max per day', () => {
    const a = assessReadiness(
      input({
        rpe: [
          { date: TODAY, rpe: 10, label: null, source: 'activity' }, // today — ignored
          { date: '2026-10-01', rpe: 10, label: null, source: 'activity' }, // 5 days ago — ignored
          { date: '2026-10-05', rpe: 5, label: null, source: 'activity' },
          { date: '2026-10-05', rpe: 7, label: 'Bike', source: 'log' },
          { date: '2026-10-04', rpe: 8, label: null, source: 'activity' },
          { date: '2026-10-03', rpe: 7, label: null, source: 'activity' },
        ],
      }),
    )
    expect(a.metrics.rpeYesterday).toBe(7)
    expect(a.metrics.rpe3dAvg).toBe(7.3)
    expect(a.rationale.find((r) => r.key === 'rpe')!.level).toBe('amber')
  })

  it('ignores out-of-range RPE values (intervals mismap)', () => {
    const a = assessReadiness(input({ rpe: [{ date: '2026-10-05', rpe: 412, label: null, source: 'activity' }] }))
    expect(a.rationale.find((r) => r.key === 'rpe')).toBeUndefined()
  })

  it('weekly check-in counts at most 1 point and only within 7 days', () => {
    const fresh = assessReadiness(
      input({ checkin: { date: '2026-10-04', sleep: 2, soreness: 9, motivation: 2 } }),
    )
    const c = fresh.rationale.find((r) => r.key === 'checkin')!
    expect(c.points).toBe(1)
    expect(c.text).toContain('soreness 9/10')
    const old = assessReadiness(
      input({ checkin: { date: '2026-09-25', sleep: 2, soreness: 9, motivation: 2 } }),
    )
    expect(old.rationale.find((r) => r.key === 'checkin')).toBeUndefined()
  })

  it('acute single-night HRV crash is amber even with a normal trend', () => {
    const a = assessReadiness(input({ readiness: readiness({ hrvDelta: -2, hrvLatestZ: -2.2, hrvStatus: 'normal' }) }))
    expect(a.rationale.find((r) => r.key === 'hrv')!.level).toBe('amber')
  })

  it('reports a building HRV baseline as info, not points', () => {
    const r = readiness({ hrvDelta: null })
    r.components.hrv.latest = 55
    const a = assessReadiness(input({ readiness: r }))
    const h = a.rationale.find((x) => x.key === 'hrv')!
    expect(h.level).toBe('info')
    expect(h.points).toBe(0)
  })
})

describe('stale wellness', () => {
  it('1 day stale: HRV/RHR still scored, last-night sleep dropped, notice raised', () => {
    const a = assessReadiness(input({ readiness: readiness({ hrvDelta: -16, sleepSec: 4 * 3600, daysStale: 1 }) }))
    expect(a.stale.isStale).toBe(true)
    expect(a.stale.wellnessIgnored).toBe(false)
    expect(a.rationale.find((r) => r.key === 'hrv')!.level).toBe('red')
    expect(a.rationale.find((r) => r.key === 'sleep')).toBeUndefined()
    expect(a.rationale.find((r) => r.key === 'data')!.text).toContain("hasn't synced")
  })

  it('≥2 days stale: wellness ignored entirely', () => {
    const a = assessReadiness(input({ readiness: readiness({ hrvDelta: -30, rhrDelta: 15, daysStale: 3 }) }))
    expect(a.stale.wellnessIgnored).toBe(true)
    expect(a.rationale.some((r) => r.key === 'hrv' || r.key === 'rhr')).toBe(false)
    expect(a.status).toBe('green')
  })

  it('no wellness at all', () => {
    const a = assessReadiness(input({ readiness: null }))
    expect(a.stale.hasWellness).toBe(false)
    expect(a.stale.isStale).toBe(true)
    expect(a.rationale[0]!.key).toBe('data')
  })

  it('works on a real computeReadinessDetail result', () => {
    const rows: ReadinessInput[] = []
    for (let i = 70; i >= 0; i--) {
      const date = addDays(TODAY, -i)
      const recent = i < 7
      rows.push({
        date,
        hrvRmssd: recent ? 48 : 60 + ((i * 7) % 5) - 2,
        restingHr: recent ? 56 : 50 + ((i * 3) % 3) - 1,
        sleepScore: null,
        sleepDurationSec: 7 * 3600,
      })
    }
    const r = computeReadinessDetail(rows, { today: TODAY })
    const a = assessReadiness(input({ readiness: r, slice: makeSlice([vo2()]) }))
    expect(a.rationale.find((x) => x.key === 'hrv')!.level).toBe('red')
    expect(a.rationale.find((x) => x.key === 'rhr')!.level).toBe('red')
    expect(a.status).toBe('red')
    expect(a.proposal.kind).toBe('rest')
  })
})

/* ─────────────────────────── Proposals ──────────────────────────────────── */

const AMBER = { readiness: readiness({ hrvDelta: -10 }), fitness: { ctl: 60, atl: 82, tsb: -22, ctl7dAgo: 58 } }
const RED = { readiness: readiness({ hrvDelta: -20, rhrDelta: 9 }) }

describe('proposals', () => {
  it('amber + VO2 with no easy day left → downgrade to Z2, same duration', () => {
    const a = assessReadiness(input({ ...AMBER, slice: makeSlice([vo2()]) }))
    expect(a.status).toBe('amber')
    const p = a.proposal
    expect(p.kind).toBe('downgrade')
    expect(p.headline).toBe('Z2, same 1h')
    expect(p.policy.approved).toBe(true)
    expect(p.actions).toHaveLength(1)
    const act = p.actions[0]!
    expect(act.type).toBe('update_session')
    if (act.type !== 'update_session') return
    expect(act.changes.durationMin).toBe(60)
    expect(act.changes.target?.zone).toBe('Z2')
    expect(act.changes.title).not.toMatch(/interval|threshold|tempo|vo2|hard/i)
    const blocks = act.changes.target!.structure!.blocks
    expect(blocks.reduce((s, b) => s + b.durationMin, 0)).toBe(60)
    expect(p.adjustedToday[0]!.intensity).toBe('easy')
  })

  it('amber + hard → swap with the next easy day ≥2 days out when clustering-safe', () => {
    const slice = makeSlice([
      vo2(10, TODAY),
      sess(11, '2026-10-07', { title: 'Easy swim', type: 'swim' }), // tomorrow, easy
      sess(12, '2026-10-08', { title: 'Recovery spin', type: 'bike', durationMin: 40 }), // +2, easy
      sess(13, '2026-10-10', { title: 'Long ride', type: 'bike', durationMin: 180 }),
    ])
    const p = assessReadiness(input({ ...AMBER, slice })).proposal
    expect(p.kind).toBe('swap')
    expect(p.headline).toBe('Swap with Thursday')
    expect(p.moves).toEqual([
      { sessionId: 10, title: 'VO2max intervals 5×4′', fromDate: TODAY, toDate: '2026-10-08' },
      { sessionId: 12, title: 'Recovery spin', fromDate: '2026-10-08', toDate: TODAY },
    ])
    expect(p.adjustedToday.map((s) => s.id)).toEqual([12])
    expect(p.adjustedToday[0]!.scheduledDate).toBe(TODAY)
    // Policy agrees: no new stacking, moves within week.
    expect(evaluateActions(p.actions, slice).summary.hasRejections).toBe(false)
  })

  it('swap never lands next to another hard day', () => {
    const slice = makeSlice([
      vo2(10, TODAY),
      sess(12, '2026-10-08', { title: 'Recovery spin', type: 'bike', durationMin: 40 }),
      sess(14, '2026-10-09', { title: 'Threshold 3×10′', type: 'run', durationMin: 60 }),
      sess(15, '2026-10-11', { title: 'Easy run', durationMin: 40 }),
    ])
    const p = assessReadiness(input({ ...AMBER, slice })).proposal
    expect(p.kind).toBe('swap')
    expect(p.moves[0]!.toDate).toBe('2026-10-11')
  })

  it('falls back to tomorrow when it is the only easy day', () => {
    const slice = makeSlice([
      vo2(10, TODAY),
      sess(11, '2026-10-07', { title: 'Easy swim', type: 'swim' }),
      sess(13, '2026-10-08', { title: 'Long ride', type: 'bike', durationMin: 180 }),
      sess(14, '2026-10-09', { title: 'Tempo run', durationMin: 50 }),
    ])
    const p = assessReadiness(input({ ...AMBER, slice })).proposal
    // Tomorrow (Wed) is adjacent to nothing hard once the VO2 leaves today, but
    // Thu is long and Fri tempo → only Wed qualifies; Fri hard is 2 days from Wed.
    expect(p.kind).toBe('swap')
    expect(p.moves[0]!.toDate).toBe('2026-10-07')
  })

  it('no swap in a race week — downgrade instead', () => {
    const slice = makeSlice(
      [vo2(10, TODAY), sess(12, '2026-10-08', { title: 'Recovery spin', type: 'bike', durationMin: 40 })],
      { raceWeek: true },
    )
    expect(assessReadiness(input({ ...AMBER, slice })).proposal.kind).toBe('downgrade')
  })

  it('swap destination days must be all-easy (strength or long days are skipped)', () => {
    const slice = makeSlice([
      vo2(10, TODAY),
      sess(12, '2026-10-08', { title: 'Gym', type: 'strength', durationMin: 40 }),
      sess(13, '2026-10-10', { title: 'Easy run', durationMin: 100 }), // long
    ])
    expect(assessReadiness(input({ ...AMBER, slice })).proposal.kind).toBe('downgrade')
  })

  it('two hard sessions today → downgrade both, no swap', () => {
    const slice = makeSlice([
      vo2(10, TODAY),
      sess(11, TODAY, { title: 'CSS 10×100', type: 'swim', durationMin: 50, sessionKey: 'k_aa' }),
      sess(12, '2026-10-08', { title: 'Recovery spin', type: 'bike', durationMin: 40 }),
    ])
    const p = assessReadiness(input({ ...AMBER, slice })).proposal
    expect(p.kind).toBe('downgrade')
    expect(p.actions).toHaveLength(2)
  })

  it('amber + long easy session → shorten to 70%', () => {
    const slice = makeSlice([sess(20, TODAY, { title: 'Long run', durationMin: 120, target: { zone: 'Z2', pacePerKm: '5:50' } })])
    const p = assessReadiness(input({ ...AMBER, slice })).proposal
    expect(p.kind).toBe('shorten')
    expect(p.headline).toBe('Shorten to 1h25')
    const act = p.actions[0]!
    if (act.type !== 'update_session') throw new Error('expected update')
    expect(act.changes.durationMin).toBe(85)
    expect(act.changes.target?.pacePerKm).toBe('5:50')
    expect(act.changes.target!.structure!.blocks.reduce((s, b) => s + b.durationMin, 0)).toBe(85)
  })

  it('shortening a brick strips leg durations so apply cannot re-inflate it', () => {
    const slice = makeSlice([
      sess(21, TODAY, {
        type: 'brick',
        title: 'Brick',
        durationMin: 150,
        target: { zone: 'Z2', bike: { duration: 120 }, run: { duration: 30 } } as never,
      }),
    ])
    const act = assessReadiness(input({ ...AMBER, slice })).proposal.actions[0]!
    if (act.type !== 'update_session') throw new Error('expected update')
    expect(act.changes.durationMin).toBe(105)
    expect((act.changes.target as Record<string, unknown>).bike).toBeUndefined()
  })

  it('amber on an easy day → no change', () => {
    const slice = makeSlice([sess(30, TODAY, { title: 'Easy run', durationMin: 45 })])
    const p = assessReadiness(input({ ...AMBER, slice })).proposal
    expect(p.kind).toBe('none')
    expect(p.headline).toBe('Keep it easy')
    expect(p.actions).toEqual([])
  })

  it('red → rest + mobility for the key session, others to rest', () => {
    const slice = makeSlice([vo2(10, TODAY), sess(11, TODAY, { type: 'swim', title: 'Easy swim', sessionKey: 'k_zz' })])
    const a = assessReadiness(input({ ...RED, slice }))
    expect(a.status).toBe('red')
    const p = a.proposal
    expect(p.kind).toBe('rest')
    expect(p.actions).toHaveLength(2)
    const byId = Object.fromEntries(
      p.actions.map((x) => [x.type === 'update_session' ? x.sessionId : 0, x.type === 'update_session' ? x.changes : null]),
    )
    expect(byId[10]).toMatchObject({ type: 'rest', title: 'Rest + mobility', durationMin: RULES.redMobilityMin })
    expect(byId[11]).toMatchObject({ type: 'rest', durationMin: 0 })
    expect(p.policy.approved).toBe(true)
    expect(p.adjustedToday.every((s) => s.intensity === 'rest')).toBe(true)
  })

  it('red on an easy-only day still prescribes rest', () => {
    const slice = makeSlice([sess(30, TODAY, { title: 'Easy run', durationMin: 45 })])
    expect(assessReadiness(input({ ...RED, slice })).proposal.kind).toBe('rest')
  })

  it('done sessions are never adjusted', () => {
    const slice = makeSlice([vo2(10, TODAY)])
    const p = assessReadiness(input({ ...RED, slice, doneSessionIds: [10] })).proposal
    expect(p.kind).toBe('none')
    expect(p.headline).toBe('Already done')
  })

  it('rest day / no plan → none', () => {
    expect(assessReadiness(input({ ...RED, slice: makeSlice([]) })).proposal.headline).toBe('Rest day')
    const np = assessReadiness(input({ ...RED, slice: null }))
    expect(np.proposal.kind).toBe('none')
    expect(np.status).toBe('red')
  })

  it('green → execute as written even for a VO2 day', () => {
    const p = assessReadiness(input({ slice: makeSlice([vo2()]) })).proposal
    expect(p.kind).toBe('none')
    expect(p.summary).toContain('VO2max')
  })

  it('every applied-path proposal passes the coach policy engine', () => {
    const slices = [
      makeSlice([vo2()]),
      makeSlice([vo2(10, TODAY), sess(12, '2026-10-08', { title: 'Recovery spin', type: 'bike', durationMin: 40 })]),
      makeSlice([sess(20, TODAY, { title: 'Long run', durationMin: 120 })]),
    ]
    for (const slice of slices) {
      for (const st of [AMBER, RED]) {
        const p = assessReadiness(input({ ...st, slice })).proposal
        if (p.actions.length === 0) continue
        expect(evaluateActions(p.actions, slice).summary.hasRejections).toBe(false)
      }
    }
  })
})

describe('determinism', () => {
  it('same input → identical output and proposal id', () => {
    const mk = () =>
      input({
        ...AMBER,
        slice: makeSlice([vo2(10, TODAY), sess(12, '2026-10-08', { title: 'Recovery spin', type: 'bike', durationMin: 40 })]),
      })
    const a = assessReadiness(mk())
    const b = assessReadiness(mk())
    expect(a).toEqual(b)
    expect(a.proposal.id).toMatch(/^2026-10-06-[0-9a-f]{8}$/)
  })

  it('proposal id changes with the actions', () => {
    expect(proposalId(TODAY, 'none', [])).not.toBe(proposalId('2026-10-07', 'none', []))
  })

  it('z2Target sums to the requested duration', () => {
    for (const d of [10, 20, 45, 60, 90, 240]) {
      const blocks = z2Target(d).structure!.blocks
      expect(blocks.reduce((s, b) => s + b.durationMin, 0)).toBe(d)
    }
  })
})
