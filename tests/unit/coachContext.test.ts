import { describe, it, expect } from 'vitest'
import {
  computeBaseline,
  computeWellnessBaselines,
  mapSyncedWorkout,
  mapWellnessRow,
  pickFitness,
} from '~~/server/services/coach/recent'

/**
 * Coach context mappers. These read the *normalized* intervals.icu payloads
 * (server/services/sync/normalize.ts) — the original bug was reading `hrv` /
 * `sleepHours`, which never exist there, so every coach turn saw null.
 */

const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

describe('mapWellnessRow', () => {
  it('maps hrvRmssd → hrv and sleepDurationSec → sleepHours (0.1h)', () => {
    const e = mapWellnessRow({
      entryDate: '2026-10-05',
      payload: {
        date: '2026-10-05',
        hrvRmssd: 62,
        restingHr: 48,
        sleepDurationSec: 26_100, // 7.25 h
        sleepScore: 81,
        readiness: null,
        soreness: 2,
        fatigue: 3,
        motivation: 2,
        mood: '2',
      },
    })
    expect(e).toMatchObject({
      date: '2026-10-05',
      hrv: 62,
      restingHr: 48,
      sleepHours: 7.3,
      sleepScore: 81,
      readiness: null,
      soreness: 2,
      fatigue: 3,
      motivation: 2,
      mood: 2,
      ctl: null,
      atl: null,
      rampRate: null,
    })
  })

  it('reads ctl/atl/rampRate from payload, falling back to raw', () => {
    expect(
      mapWellnessRow({ entryDate: '2026-10-05', payload: { ctl: 61.234, atl: 70.06, rampRate: 4.44 } }),
    ).toMatchObject({ ctl: 61.2, atl: 70.1, rampRate: 4.4 })
    expect(
      mapWellnessRow({ entryDate: '2026-10-05', payload: {}, raw: { ctl: 55, atl: 50, mood: 3 } }),
    ).toMatchObject({ ctl: 55, atl: 50, mood: 3 })
  })

  it('tolerates empty / legacy payloads', () => {
    const e = mapWellnessRow({ entryDate: '2026-10-05', payload: null })
    expect(e.hrv).toBeNull()
    expect(e.sleepHours).toBeNull()
    expect(mapWellnessRow({ entryDate: 'x', payload: { hrv: 40, sleepHours: 6.5 } })).toMatchObject({
      hrv: 40,
      sleepHours: 6.5,
    })
  })
})

describe('computeBaseline', () => {
  const today = '2026-10-06'

  it('flags a suppressed 7-day HRV vs the 60-day norm', () => {
    const series = []
    for (let i = 7; i < 60; i++) series.push({ date: addDays(today, -i), value: i % 2 ? 58 : 62 })
    for (let i = 0; i < 7; i++) series.push({ date: addDays(today, -i), value: 50 })
    const b = computeBaseline(series, today)
    expect(b.samples7d).toBe(7)
    expect(b.samples60d).toBe(60)
    expect(b.latest).toBe(50)
    expect(b.mean7d).toBe(50)
    expect(b.mean60d).toBeGreaterThan(58)
    expect(b.deviationPct).toBeLessThan(-10)
    expect(b.zScore).toBeLessThan(-1)
    expect(b.flag).toBe('low')
  })

  it('reports insufficient data instead of guessing', () => {
    const b = computeBaseline(
      [
        { date: today, value: 55 },
        { date: addDays(today, -1), value: null },
      ],
      today,
    )
    expect(b.flag).toBe('insufficient_data')
    expect(b.mean7d).toBeNull()
    expect(b.mean60d).toBeNull()
    expect(b.latest).toBe(55)
  })

  it('ignores entries outside the window and in the future', () => {
    const b = computeBaseline(
      [
        { date: addDays(today, 1), value: 999 },
        { date: addDays(today, -60), value: 999 },
      ],
      today,
    )
    expect(b.samples60d).toBe(0)
    expect(b.latest).toBeNull()
  })

  it('computes HRV and RHR baselines from mapped wellness', () => {
    const entries = Array.from({ length: 30 }, (_, i) =>
      mapWellnessRow({
        entryDate: addDays(today, -i),
        payload: { hrvRmssd: 60, restingHr: i < 7 ? 56 : 48 + (i % 3) },
      }),
    )
    const b = computeWellnessBaselines(entries, today)
    expect(b.hrv.flag).toBe('normal')
    expect(b.restingHr.flag).toBe('high')
  })
})

describe('mapSyncedWorkout', () => {
  it('maps power, pace, intensity and a sane RPE compactly', () => {
    const run = mapSyncedWorkout({
      workoutDate: '2026-10-03',
      sportType: 'run',
      payload: {
        date: '2026-10-03',
        sport: 'run',
        title: 'Track 3x1k',
        durationSec: 3_600,
        distanceM: 11_234,
        trainingLoad: 88.6,
        intensity: 91.2,
        avgHr: 152.4,
        paceSecondsPerKm: 320.4,
        perceivedExertion: 7,
        isRace: false,
      },
    })
    expect(run).toMatchObject({
      sport: 'run',
      durationMin: 60,
      distanceKm: 11.2,
      trainingLoad: 89,
      intensity: 91,
      avgHr: 152,
      pacePerKm: '5:20',
      pacePer100m: null,
      rpe: 7,
      avgPower: null,
    })
  })

  it('drops out-of-range RPE and reads raw decoupling / eFTP', () => {
    const ride = mapSyncedWorkout({
      workoutDate: '2026-10-04',
      sportType: 'bike',
      payload: { sport: 'bike', avgPower: 180.2, weightedAvgPower: 201.7, perceivedExertion: 450 },
      raw: { decoupling: 3.456, icu_pm_ftp: 236.4, icu_efficiency_factor: 1.4567 },
    })
    expect(ride).toMatchObject({
      avgPower: 180,
      normalizedPower: 202,
      rpe: null,
      decouplingPct: 3.5,
      estimatedFtp: 236,
      efficiencyFactor: 1.46,
      pacePerKm: null,
    })
  })

  it('formats swim pace per 100m', () => {
    const swim = mapSyncedWorkout({
      workoutDate: '2026-10-02',
      sportType: 'swim',
      payload: { sport: 'swim', paceSecondsPerKm: 1_150 },
    })
    expect(swim.pacePer100m).toBe('1:55')
    expect(swim.pacePerKm).toBeNull()
  })
})

describe('pickFitness', () => {
  it('prefers the latest wellness ctl/atl', () => {
    const wellness = [
      mapWellnessRow({ entryDate: '2026-10-06', payload: {} }),
      mapWellnessRow({ entryDate: '2026-10-05', payload: { ctl: 60, atl: 72, rampRate: 5 } }),
    ]
    expect(pickFitness(wellness, [])).toEqual({
      ctl: 60,
      atl: 72,
      tsb: -12,
      rampRate: 5,
      asOf: '2026-10-05',
      source: 'wellness',
    })
  })

  it('falls back to the latest activity snapshot', () => {
    const f = pickFitness(
      [],
      [
        { workoutDate: '2026-10-05', payload: { date: '2026-10-05' } },
        { workoutDate: '2026-10-04', payload: { date: '2026-10-04', ctl: 50.04, atl: 45 } },
      ],
    )
    expect(f).toMatchObject({ ctl: 50, atl: 45, tsb: 5, asOf: '2026-10-04', source: 'activity' })
  })

  it('returns nulls when nothing is known', () => {
    expect(pickFitness([], []).source).toBeNull()
  })
})
