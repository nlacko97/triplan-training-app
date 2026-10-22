import { describe, it, expect } from 'vitest'
import {
  buildDiagnosticTests,
  detectMissingMetrics,
  hasAnyMissingMetrics,
} from '../../server/services/plan/tests'
import { planSessionAiSchema, type PlanGenerationInput } from '~~/shared/schemas/plan'
import type { AthleteMetricsInput } from '~~/shared/schemas/metrics'

function baseInput(overrides: Partial<PlanGenerationInput> = {}): PlanGenerationInput {
  return {
    startDate: '2026-06-01',
    races: [{ raceId: 1, priority: 'A' }],
    weeklyHoursTarget: 10,
    availableDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
    preferredLongRideDay: 'saturday',
    preferredLongRunDay: 'thursday',
    preferredRestDay: 'sunday',
    periodization: 'three_build_one_deload',
    focusPrompt: null,
    ...overrides,
  }
}

describe('detectMissingMetrics', () => {
  it('detects missing FTP / CSS / threshold independently', () => {
    expect(detectMissingMetrics({} as AthleteMetricsInput)).toEqual({
      ftp: true,
      threshold: true,
      css: true,
    })
    expect(
      detectMissingMetrics({ ftpWatts: 250 } as AthleteMetricsInput),
    ).toEqual({ ftp: false, threshold: true, css: true })
    expect(
      detectMissingMetrics({
        ftpWatts: 250,
        cssSecondsPer100m: 95,
        thresholdPacePerKmSeconds: 240,
      } as AthleteMetricsInput),
    ).toEqual({ ftp: false, threshold: false, css: false })
  })

  it('hasAnyMissingMetrics returns false when nothing is missing', () => {
    expect(
      hasAnyMissingMetrics({ ftp: false, threshold: false, css: false }),
    ).toBe(false)
    expect(
      hasAnyMissingMetrics({ ftp: true, threshold: false, css: false }),
    ).toBe(true)
  })
})

describe('buildDiagnosticTests', () => {
  it('emits zero sessions when no metrics are missing', () => {
    const sessions = buildDiagnosticTests({
      missing: { ftp: false, threshold: false, css: false },
      weekNumber: 1,
      input: baseInput(),
    })
    expect(sessions).toEqual([])
  })

  it('emits exactly one bike FTP test on long-ride day when only FTP is missing', () => {
    const sessions = buildDiagnosticTests({
      missing: { ftp: true, threshold: false, css: false },
      weekNumber: 1,
      input: baseInput({ preferredLongRideDay: 'saturday' }),
    })
    expect(sessions).toHaveLength(1)
    expect(sessions[0]!.type).toBe('test')
    expect(sessions[0]!.dayOfWeek).toBe(6) // Saturday
    expect(sessions[0]!.title.toLowerCase()).toContain('ftp')
  })

  it('places all three tests on distinct days when all metrics missing', () => {
    const sessions = buildDiagnosticTests({
      missing: { ftp: true, threshold: true, css: true },
      weekNumber: 1,
      input: baseInput({
        preferredLongRideDay: 'saturday',
        preferredLongRunDay: 'thursday',
      }),
    })
    expect(sessions).toHaveLength(3)
    const days = sessions.map((s) => s.dayOfWeek)
    expect(new Set(days).size).toBe(3) // distinct
    // FTP on long-ride day, threshold on long-run day
    const ftp = sessions.find((s) => s.sessionKey.includes('ftp'))!
    const run = sessions.find((s) => s.sessionKey.includes('threshold'))!
    expect(ftp.dayOfWeek).toBe(6) // Saturday
    expect(run.dayOfWeek).toBe(4) // Thursday
  })

  it('falls back to next free day when long-ride day collides', () => {
    // Configure: long-ride and long-run both on Thursday — they collide.
    const sessions = buildDiagnosticTests({
      missing: { ftp: true, threshold: true, css: false },
      weekNumber: 1,
      input: baseInput({
        preferredLongRideDay: 'thursday',
        preferredLongRunDay: 'thursday',
      }),
    })
    expect(sessions).toHaveLength(2)
    const days = sessions.map((s) => s.dayOfWeek)
    expect(new Set(days).size).toBe(2) // no overlap despite preference collision
  })

  it('every emitted session conforms to the plan session schema', () => {
    const sessions = buildDiagnosticTests({
      missing: { ftp: true, threshold: true, css: true },
      weekNumber: 1,
      input: baseInput(),
    })
    for (const s of sessions) {
      const parsed = planSessionAiSchema.safeParse(s)
      expect(parsed.success, JSON.stringify(parsed)).toBe(true)
    }
  })

  it('every emitted session has blocks summing to its durationMin', () => {
    const sessions = buildDiagnosticTests({
      missing: { ftp: true, threshold: true, css: true },
      weekNumber: 1,
      input: baseInput(),
    })
    for (const s of sessions) {
      const blocks = s.target?.structure?.blocks ?? []
      const sum = blocks.reduce((acc, b) => acc + b.durationMin, 0)
      expect(sum).toBe(s.durationMin)
    }
  })

  it('every emitted session is anchored to weekNumber 1', () => {
    const sessions = buildDiagnosticTests({
      missing: { ftp: true, threshold: true, css: true },
      weekNumber: 1,
      input: baseInput(),
    })
    expect(sessions.every((s) => s.weekNumber === 1)).toBe(true)
  })

  it('respects rest-day preference — never emits a test on the rest day', () => {
    const sessions = buildDiagnosticTests({
      missing: { ftp: true, threshold: true, css: true },
      weekNumber: 1,
      input: baseInput({
        availableDays: ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'],
        preferredRestDay: 'sunday',
      }),
    })
    expect(sessions.every((s) => s.dayOfWeek !== 7)).toBe(true)
  })
})
