import { z } from 'zod'
import { sessionTargetSchema, sessionTypeSchema } from './plan'

/**
 * Phase 4 inputs — session completion logs, weekly check-ins, and custom-workout
 * payloads. Validation is strict on the server side; the UI mirrors these to
 * keep the form state honest.
 */

/* ──────────────────────── Session logs ──────────────────────── */

export const sessionLogStatusSchema = z.enum(['completed', 'skipped'])
export type SessionLogStatus = z.infer<typeof sessionLogStatusSchema>

export const sessionLogInputSchema = z
  .object({
    status: sessionLogStatusSchema,
    actualDurationMin: z.number().int().min(0).max(900).optional().nullable(),
    rpe: z.number().int().min(1).max(10).optional().nullable(),
    notes: z.string().max(2000).optional().nullable(),
  })
  .refine((v) => v.status === 'completed' || v.rpe == null, {
    message: 'RPE is only set for completed sessions.',
    path: ['rpe'],
  })

export type SessionLogInput = z.infer<typeof sessionLogInputSchema>

export type ApiSessionLog = {
  sessionKey: string
  weekNumber: number
  status: SessionLogStatus
  actualDurationMin: number | null
  rpe: number | null
  notes: string | null
  updatedAt: string
}

/* ──────────────────────── Weekly check-ins ──────────────────────── */

export const weeklyCheckinInputSchema = z.object({
  sleep: z.number().int().min(1).max(10).optional().nullable(),
  soreness: z.number().int().min(1).max(10).optional().nullable(),
  motivation: z.number().int().min(1).max(10).optional().nullable(),
  comments: z.string().max(2000).optional().nullable(),
})

export type WeeklyCheckinInput = z.infer<typeof weeklyCheckinInputSchema>

export type ApiWeeklyCheckin = {
  weekNumber: number
  sleep: number | null
  soreness: number | null
  motivation: number | null
  comments: string | null
  checkinAt: string
}

/* ──────────────────────── Custom workouts ──────────────────────── */

/**
 * Used by both "add new custom session" (POST) and "override a planned
 * session" (PUT). For overrides, every field is optional — only those present
 * win against the AI-generated plan_sessions row.
 */
export const customSessionPayloadSchema = z.object({
  type: sessionTypeSchema.optional(),
  title: z.string().min(2).max(120).optional(),
  description: z.string().max(800).nullable().optional(),
  durationMin: z.number().int().min(0).max(600).nullable().optional(),
  target: sessionTargetSchema.optional(),
})

export type CustomSessionPayload = z.infer<typeof customSessionPayloadSchema>

/**
 * Add a brand-new session into a week (source='custom'). All identifying
 * fields are required so the new session lands on a specific day.
 */
export const customSessionCreateSchema = z.object({
  weekNumber: z.number().int().positive(),
  dayOfWeek: z.number().int().min(1).max(7),
  type: sessionTypeSchema,
  title: z.string().min(2).max(120),
  description: z.string().max(800).nullable().optional(),
  durationMin: z.number().int().min(0).max(600).nullable().optional(),
  target: sessionTargetSchema.optional(),
})

export type CustomSessionCreateInput = z.infer<typeof customSessionCreateSchema>
