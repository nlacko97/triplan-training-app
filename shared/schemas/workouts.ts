import { z } from 'zod'
import type { DocDiff } from '../workout/compare'
import type { ResolvedStep, ResolvedWorkout } from '../workout/resolve'
import type { AthleteWorkoutSettings, WorkoutSport } from '../workout/types'
import type { ApiSessionPush, PlanSessionType } from './plan'

/** Request/response shapes for the workout builder API (`/api/workouts/*`). */

export const workoutSportSchema = z.enum(['run', 'bike'])

export const workoutTextSchema = z.string().max(6000)

export const libraryWorkoutInputSchema = z.object({
  name: z.string().trim().min(1).max(120),
  sport: workoutSportSchema,
  text: workoutTextSchema,
})
export type LibraryWorkoutInput = z.infer<typeof libraryWorkoutInputSchema>

export const verifyWorkoutInputSchema = z.object({
  sport: workoutSportSchema,
  text: workoutTextSchema.refine((t) => t.trim().length > 0, 'Workout is empty'),
})

export const scheduleWorkoutInputSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
})

export const sessionWorkoutInputSchema = z.object({
  text: workoutTextSchema.refine((t) => t.trim().length > 0, 'Workout is empty'),
  title: z.string().trim().min(2).max(120).optional(),
})

export type ApiLibraryWorkout = {
  id: number
  name: string
  sport: WorkoutSport
  text: string
  createdAt: string
  updatedAt: string
}

export type ApiWorkoutSettings = {
  settings: AthleteWorkoutSettings
  zoneCounts: Record<WorkoutSport, { power: number; hr: number; pace: number }>
  source: 'live' | 'cached' | 'app' | 'none'
  fetchedAt: string | null
}

export type ApiVerifyResult = {
  /** Empty when intervals parses the text exactly like our preview. */
  diffs: DocDiff[]
  intervals: { steps: number; movingTime: number | null; distance: number | null; load: number | null }
}

/** A plan session opened in the builder. */
export type ApiSessionWorkout = {
  session: {
    id: number
    title: string
    type: PlanSessionType
    scheduledDate: string
    source: 'plan' | 'custom'
  }
  sport: WorkoutSport
  text: string
  /** 'text' = written in the builder; 'generated' = converted from the AI plan's blocks. */
  origin: 'text' | 'generated'
  push: ApiSessionPush | null
  /** The activity done for this session, if linked. */
  activity: ApiPlannedActivity | null
}

/** A library workout pushed straight to a calendar date (no plan session). */
export type ApiLibraryPush = {
  date: string
  pushedAt: string
  /** The workout's text or name changed since this push. */
  stale: boolean
  parseMismatch: boolean
  load: number | null
}

export type ApiLibraryPushes = {
  pushes: ApiLibraryPush[]
  /** Active plan range ("Add to plan" only accepts dates inside it). */
  plan: { startDate: string; endDate: string } | null
}

/* ───────────────────────── activity ↔ planned workout links ───────────────────────── */

export const activityLinkInputSchema = z.discriminatedUnion('kind', [
  /** A workout already on the intervals.icu calendar (workout_pushes row). */
  z.object({ kind: z.literal('push'), externalId: z.string().min(1).max(200) }),
  /** A session of the active plan. */
  z.object({ kind: z.literal('plan'), sessionId: z.number().int().positive() }),
  /** Any library workout (not necessarily pushed). */
  z.object({ kind: z.literal('library'), workoutId: z.number().int().positive() }),
])
export type ActivityLinkInput = z.infer<typeof activityLinkInputSchema>

export type ApiActivityLink = {
  source: 'paired' | 'matched' | 'manual'
  plannedExternalId: string
  title: string
  sport: WorkoutSport
  plannedDate: string | null
  intervalsEventId: number | null
  libraryWorkoutId: number | null
  /** Plan session this was scheduled as (active plan), for deep links. */
  planSessionId: number | null
}

export type ApiLinkedPlanned = {
  link: ApiActivityLink
  text: string
  /** Resolved against the athlete's current intervals.icu thresholds. */
  timeline: ResolvedStep[]
  totals: ResolvedWorkout['totals']
  missing: string[]
  /** Unit key for paces (`km`, `mi` …), from intervals' pace_units. */
  paceUnit: string
  /**
   * The thresholds the targets resolved against (W, bpm, m/s), so the chart
   * can put pace, heart-rate and power steps on one % of threshold axis.
   */
  thresholds: { power: number | null; hr: number | null; pace: number | null }
}

export type ApiLinkCandidate = {
  /** Stable key for the list. */
  key: string
  group: 'calendar' | 'plan' | 'library'
  title: string
  sub: string
  sport: WorkoutSport
  input: ActivityLinkInput
}

export type ApiLinkCandidates = { candidates: ApiLinkCandidate[] }

/** The activity that fulfilled a planned workout. */
export type ApiPlannedActivity = {
  externalId: string
  title: string
  date: string
  source: 'paired' | 'matched' | 'manual'
}
