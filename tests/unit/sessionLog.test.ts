import { describe, it, expect } from 'vitest'
import {
  customSessionCreateSchema,
  customSessionPayloadSchema,
  sessionLogInputSchema,
  weeklyCheckinInputSchema,
} from '~~/shared/schemas/sessionLog'

describe('sessionLogInputSchema', () => {
  it('accepts a minimal completed log', () => {
    const r = sessionLogInputSchema.safeParse({ status: 'completed' })
    expect(r.success).toBe(true)
  })

  it('accepts completed with rpe and duration', () => {
    const r = sessionLogInputSchema.safeParse({
      status: 'completed',
      rpe: 7,
      actualDurationMin: 65,
      notes: 'felt strong',
    })
    expect(r.success).toBe(true)
  })

  it('rejects rpe out of range', () => {
    const r = sessionLogInputSchema.safeParse({ status: 'completed', rpe: 11 })
    expect(r.success).toBe(false)
  })

  it('rejects rpe on a skipped session', () => {
    const r = sessionLogInputSchema.safeParse({ status: 'skipped', rpe: 5 })
    expect(r.success).toBe(false)
    if (!r.success) {
      const issue = r.error.issues.find((i) => i.path[0] === 'rpe')
      expect(issue).toBeDefined()
    }
  })

  it('accepts a skipped log with no extras', () => {
    const r = sessionLogInputSchema.safeParse({ status: 'skipped' })
    expect(r.success).toBe(true)
  })

  it('rejects unknown statuses', () => {
    const r = sessionLogInputSchema.safeParse({ status: 'maybe' })
    expect(r.success).toBe(false)
  })

  it('rejects negative duration', () => {
    const r = sessionLogInputSchema.safeParse({ status: 'completed', actualDurationMin: -1 })
    expect(r.success).toBe(false)
  })
})

describe('weeklyCheckinInputSchema', () => {
  it('accepts a full check-in', () => {
    const r = weeklyCheckinInputSchema.safeParse({
      sleep: 8,
      soreness: 4,
      motivation: 9,
      comments: 'big week',
    })
    expect(r.success).toBe(true)
  })

  it('accepts an empty check-in (all nulls)', () => {
    const r = weeklyCheckinInputSchema.safeParse({})
    expect(r.success).toBe(true)
  })

  it('rejects out-of-range scales', () => {
    const r = weeklyCheckinInputSchema.safeParse({ sleep: 0 })
    expect(r.success).toBe(false)
  })

  it('rejects long comments', () => {
    const r = weeklyCheckinInputSchema.safeParse({ comments: 'x'.repeat(2001) })
    expect(r.success).toBe(false)
  })
})

describe('customSessionCreateSchema', () => {
  it('accepts a minimal new session', () => {
    const r = customSessionCreateSchema.safeParse({
      weekNumber: 3,
      dayOfWeek: 2,
      type: 'bike',
      title: 'Z2 endurance',
    })
    expect(r.success).toBe(true)
  })

  it('rejects dayOfWeek 0', () => {
    const r = customSessionCreateSchema.safeParse({
      weekNumber: 1,
      dayOfWeek: 0,
      type: 'run',
      title: 'Easy run',
    })
    expect(r.success).toBe(false)
  })

  it('rejects dayOfWeek 8', () => {
    const r = customSessionCreateSchema.safeParse({
      weekNumber: 1,
      dayOfWeek: 8,
      type: 'run',
      title: 'Easy run',
    })
    expect(r.success).toBe(false)
  })

  it('rejects a too-short title', () => {
    const r = customSessionCreateSchema.safeParse({
      weekNumber: 1,
      dayOfWeek: 1,
      type: 'run',
      title: 'x',
    })
    expect(r.success).toBe(false)
  })

  it('rejects unknown type', () => {
    const r = customSessionCreateSchema.safeParse({
      weekNumber: 1,
      dayOfWeek: 1,
      type: 'yoga',
      title: 'Recovery yoga',
    })
    expect(r.success).toBe(false)
  })
})

describe('customSessionPayloadSchema', () => {
  it('accepts an empty payload (schema-level — server forbids empty separately)', () => {
    const r = customSessionPayloadSchema.safeParse({})
    expect(r.success).toBe(true)
  })

  it('accepts a partial override (title only)', () => {
    const r = customSessionPayloadSchema.safeParse({ title: 'Tempo run revisited' })
    expect(r.success).toBe(true)
  })

  it('accepts an explicit null description (clearing the field)', () => {
    const r = customSessionPayloadSchema.safeParse({ description: null })
    expect(r.success).toBe(true)
  })

  it('accepts target with structured fields', () => {
    const r = customSessionPayloadSchema.safeParse({
      target: { zone: 'Z4', rpe: 7, pacePerKm: '4:30' },
    })
    expect(r.success).toBe(true)
  })

  it('rejects an out-of-range target rpe', () => {
    const r = customSessionPayloadSchema.safeParse({ target: { rpe: 12 } })
    expect(r.success).toBe(false)
  })
})
