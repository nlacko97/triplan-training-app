import { describe, it, expect } from 'vitest'
import {
  computeReadiness,
  computeReadinessDetail,
  readinessHistory,
  READINESS_BASELINE_DAYS,
  READINESS_ROLLING_DAYS,
  type ReadinessInput,
} from '../../shared/readiness'

/**
 * Shared readiness model: 7-day rolling HRV/RHR vs the 60-day baseline before
 * it, plus sleep, with an explicit staleness flag.
 */

const TODAY = '2026-10-06'

function isoDaysAgo(n: number, from = TODAY): string {
  const d = new Date(`${from}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() - n)
  return d.toISOString().slice(0, 10)
}

/** Deterministic wobble so the baseline has a non-trivial SD. */
const wobble = (i: number, amp: number) => (i % 2 === 0 ? amp : -amp)

function history(opts: {
  days: number
  endDaysAgo?: number
  hrv: (daysAgo: number, i: number) => number | null
  rhr?: (daysAgo: number, i: number) => number | null
  sleepScore?: number | null
}): ReadinessInput[] {
  const end = opts.endDaysAgo ?? 0
  const out: ReadinessInput[] = []
  for (let k = opts.days - 1 + end, i = 0; k >= end; k--, i++) {
    out.push({
      date: isoDaysAgo(k),
      hrvRmssd: opts.hrv(k - end, i),
      restingHr: opts.rhr ? opts.rhr(k - end, i) : null,
      sleepScore: opts.sleepScore ?? null,
      sleepDurationSec: null,
    })
  }
  return out
}

describe('computeReadinessDetail', () => {
  it('scores ~65 when everything sits on baseline', () => {
    const d = computeReadinessDetail(
      history({ days: 67, hrv: (_a, i) => 60 + wobble(i, 4), rhr: (_a, i) => 50 + wobble(i, 1), sleepScore: 65 }),
      { today: TODAY },
    )
    expect(d.components.hrv.status).toBe('normal')
    expect(d.components.restingHr.status).toBe('normal')
    expect(d.score).toBeGreaterThanOrEqual(60)
    expect(d.score).toBeLessThanOrEqual(70)
    expect(d.isStale).toBe(false)
    expect(d.asOfDate).toBe(TODAY)
  })

  it('a week of suppressed HRV stays "below" instead of becoming the new normal', () => {
    const entries = history({
      days: 67,
      hrv: (daysAgo, i) => (daysAgo < READINESS_ROLLING_DAYS ? 45 : 60 + wobble(i, 4)),
      rhr: (daysAgo, i) => (daysAgo < READINESS_ROLLING_DAYS ? 56 : 50 + wobble(i, 1)),
    })
    const d = computeReadinessDetail(entries, { today: TODAY })
    expect(d.components.hrv.status).toBe('below')
    expect(d.components.restingHr.status).toBe('above')
    expect(d.components.hrv.deltaPct!).toBeLessThan(-20)
    expect(d.score!).toBeLessThan(50)
    // The old 7-day-baseline model would have called this ~65 ("Primed").
  })

  it('uses only the 60 days before the rolling window as baseline', () => {
    const entries = history({ days: 120, hrv: (_a, i) => 60 + wobble(i, 3) })
    const d = computeReadinessDetail(entries, { today: TODAY })
    expect(d.components.hrv.baselinePoints).toBe(READINESS_BASELINE_DAYS)
  })

  it('flags stale data when today has not synced', () => {
    const entries = history({ days: 67, endDaysAgo: 2, hrv: (_a, i) => 60 + wobble(i, 4), sleepScore: 70 })
    const d = computeReadinessDetail(entries, { today: TODAY })
    expect(d.asOfDate).toBe(isoDaysAgo(2))
    expect(d.isStale).toBe(true)
    expect(d.daysStale).toBe(2)
    expect(d.score).not.toBeNull()
  })

  it('anchors on the latest entry that has a signal (empty today row is skipped)', () => {
    const entries = history({ days: 67, endDaysAgo: 1, hrv: (_a, i) => 60 + wobble(i, 4) })
    entries.push({ date: TODAY, hrvRmssd: null, restingHr: null, sleepScore: null, sleepDurationSec: null })
    const d = computeReadinessDetail(entries, { today: TODAY })
    expect(d.asOfDate).toBe(isoDaysAgo(1))
    expect(d.isStale).toBe(true)
  })

  it('does not score HRV without enough baseline history', () => {
    const entries = history({ days: 10, hrv: () => 60 })
    const d = computeReadinessDetail(entries, { today: TODAY })
    expect(d.components.hrv.status).toBe('unknown')
    expect(d.components.hrv.subscore).toBeNull()
    expect(d.score).toBeNull() // no sleep either → not enough weight
  })

  it('uses an upstream intervals.icu readiness verbatim', () => {
    const entries = history({ days: 3, hrv: () => 60 })
    entries[entries.length - 1]!.readiness = 77
    const d = computeReadinessDetail(entries, { today: TODAY })
    expect(d.score).toBe(77)
    expect(d.source).toBe('intervals.icu')
  })

  it('orders unsorted dated input by date', () => {
    const entries = history({ days: 67, hrv: (_a, i) => 60 + wobble(i, 4), sleepScore: 60 })
    const shuffled = [...entries].reverse()
    expect(computeReadinessDetail(shuffled, { today: TODAY })).toEqual(
      computeReadinessDetail(entries, { today: TODAY }),
    )
  })
})

describe('computeReadiness (backward compatible)', () => {
  it('returns number | null and works without dates', () => {
    const entries = history({ days: 67, hrv: (_a, i) => 60 + wobble(i, 4), sleepScore: 70 }).map(
      ({ date: _date, ...rest }) => rest,
    )
    const score = computeReadiness(entries)
    expect(typeof score).toBe('number')
    expect(computeReadiness([])).toBeNull()
  })
})

describe('readinessHistory', () => {
  it('scores each of the last N days from the history up to that day', () => {
    const entries = history({ days: 80, hrv: (_a, i) => 60 + wobble(i, 4), sleepScore: 70 })
    const rows = readinessHistory(entries, 14)
    expect(rows).toHaveLength(14)
    expect(rows[13]!.entry.date).toBe(TODAY)
    expect(rows.every((r) => r.score !== null)).toBe(true)
  })
})
