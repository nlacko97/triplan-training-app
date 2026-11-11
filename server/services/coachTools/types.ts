import type { z } from 'zod/v4'
import type { Activity, SportType } from '../sync/normalize'
import type { FitSummary } from '../sync/fitSummary'
import type { FitnessPoint } from '../insights/fitness'
import type { DurabilityRecord } from '../durability/types'
import type { GarminDay } from '~~/shared/types/garmin'
import type { ApiNote, NoteKind } from '~~/shared/schemas/notes'
import type { ZoneBand } from '~~/shared/schemas/zones'
import type { ThresholdValues } from '../../db/schema/athlete'
import type { WorkoutSettingsResult } from '../workouts/settings'
import type { PlanSlice } from '../coach/types'
import type { ReplayLap } from '../replay/types'

/**
 * Coaching tool layer: typed, user-scoped, provider-agnostic.
 *
 * A tool is a name, a description written for the model, a zod (v4) input
 * schema and a handler that returns compact JSON. Handlers never touch the
 * database: they read through `CoachData`, which is built for exactly one
 * athlete (see data.ts), so a tool cannot reach another user's rows and the
 * model never writes SQL. Write tools (`kind: 'propose'`) only return a
 * proposal; the UI applies it after the athlete confirms (proposals.ts).
 * Draft tools (`kind: 'draft'`) save a week draft or a session change through
 * `ToolContext.drafts`; it reaches the plan only when the athlete accepts it in
 * the app (Plan page).
 */

export type ToolKind = 'read' | 'propose' | 'draft'

export type CoachTool<I extends z.ZodType = z.ZodType, O = unknown> = {
  name: string
  description: string
  kind: ToolKind
  input: I
  handler: (input: z.output<I>, ctx: ToolContext) => Promise<O>
}

/** Identity helper that keeps the handler's input typed from its schema. */
export function defineTool<I extends z.ZodType, O>(tool: CoachTool<I, O>): CoachTool<I, O> {
  return tool
}

export type ToolContext = { data: CoachData; drafts?: DraftWriter }

/** The plan week a draft is for, as the draft tools need it. */
export type DraftWeekContext = {
  planId: number
  weekNumber: number
  /** Monday of the week. */
  weekOf: string
  /** Outline minutes for the week (null when the plan has no outline). */
  targetMinutes: number | null
  /** Pre-placed sessions for the week that the draft must plan around (tests). */
  fixed: import('~~/shared/schemas/plan').PlanSessionAi[]
  /** The week's effective sessions now in the plan. */
  existing: Array<{ sessionKey: string; date: string; type: string; title: string; durationMin: number | null; workoutText: string | null }>
}

/** Saves drafts for one athlete's active plan (server/services/plan/weekDraft.ts). */
export interface DraftWriter {
  weekContext(date: string): Promise<DraftWeekContext | { error: string }>
  save(draft: {
    planId: number
    weekNumber: number
    rationale: string | null
    context: string | null
    sessions: import('~~/shared/schemas/weekDraft').WeekDraftSession[]
    summary: import('~~/shared/schemas/weekDraft').WeekDraftSummary
  }): Promise<{ id: number }>
}

export type ActivityRecord = {
  externalId: string
  activity: Activity
  fit: FitSummary | null
  /** intervals.icu `interval_summary`, e.g. ["3x 400m 129bpm"]. Structure hint. */
  intervalSummary: string[] | null
}

export type WellnessDay = { date: string; payload: Record<string, unknown> }

export type MetricsPayload = {
  ftpWatts?: number | null
  ftpTestDate?: string | null
  ftpTestType?: string | null
  cssSecondsPer100m?: number | null
  cssTestDate?: string | null
  run5kSeconds?: number | null
  run10kSeconds?: number | null
  thresholdPacePerKmSeconds?: number | null
  easyPacePerKmSeconds?: number | null
  maxHr?: number | null
  hrZone4Bpm?: number | null
  powerZones?: ZoneBand[] | null
  paceZones?: ZoneBand[] | null
  hrZones?: ZoneBand[] | null
}

export type ThresholdHistoryEntry = { effectiveDate: string; source: string; payload: ThresholdValues }

export type ThresholdSuggestion = {
  metric: string
  currentValue: number | null
  proposedValue: number
  confidence: string
  method: string | null
  createdAt: string
}

export type TestEntry = { testType: string; value: number; unit: string; testedAt: string; notes: string | null }

export type PlanSessionLite = {
  /** plan_sessions.id: what propose_plan_changes actions reference. */
  id: number
  sessionKey: string
  weekNumber: number
  date: string
  type: string
  title: string
  durationMin: number | null
  description: string | null
  /** intervals.icu workout text when the session has one (pushed verbatim). */
  workoutText: string | null
  /** The session's target (zone, rpe, power, pace, HR, notes), overrides applied. */
  target?: Record<string, unknown>
  moved: boolean
}

export type PlanWindow = {
  plan: { id: number; name: string; startDate: string; endDate: string }
  weeks: { weekNumber: number; phase: string; focus: string | null; targetMinutes: number | null }[]
  /** Effective sessions (overrides, soft-deletes and moves applied) in the window. */
  sessions: PlanSessionLite[]
}

/** The athlete's own post-session answer and the debrief written for it. */
export type ActivityFeedback = {
  rpe: number | null
  note: string | null
  debrief: string | null
}

export type RaceLite = { name: string; distance: string; date: string; location: string | null; notes: string | null }

/** Everything the tools may read, already scoped to one athlete. */
export interface CoachData {
  readonly userId: string
  /** The athlete's local "today" (YYYY-MM-DD). */
  readonly today: string
  /** True when Garmin-sourced data is left out because the athlete hasn't allowed AI to read it (shared/consent.ts). */
  readonly garminExcluded?: boolean
  listActivities(q: { from: string; to: string; sport?: SportType }): Promise<ActivityRecord[]>
  getActivity(externalId: string): Promise<ActivityRecord | null>
  /** Raw intervals.icu streams JSON (Garmin FIT streams under the same names for Garmin rows); null when unavailable. */
  getStreams(externalId: string, types?: string[]): Promise<unknown | null>
  listWellness(from: string, to: string): Promise<WellnessDay[]>
  listGarminDays(from: string, to: string): Promise<GarminDay[]>
  getMetrics(): Promise<MetricsPayload>
  listThresholdHistory(): Promise<ThresholdHistoryEntry[]>
  listPendingThresholdSuggestions(): Promise<ThresholdSuggestion[]>
  listTests(limit: number): Promise<TestEntry[]>
  getFitnessSeries(from: string, to: string): Promise<FitnessPoint[]>
  getPlanWindow(from: string, to: string): Promise<PlanWindow | null>
  listRaces(fromIso: string): Promise<RaceLite[]>
  listNotes(filter: { kinds?: NoteKind[]; includeArchived?: boolean }): Promise<ApiNote[]>
  getDurability(externalIds: string[]): Promise<Map<string, DurabilityRecord>>
  /** The athlete's intervals.icu sport settings: workout targets resolve against these. */
  getWorkoutSettings(): Promise<WorkoutSettingsResult>
  /** intervals.icu's interval laps (WORK / RECOVERY …) for an activity; [] when unavailable. */
  getLaps(externalId: string): Promise<ReplayLap[]>
  /** The active plan as the plan-change policy sees it (overrides applied); null without one. */
  getPlanSlice(): Promise<PlanSlice | null>
  /** "How did it feel?" answers and debriefs, keyed by activity external id. */
  listFeedback(externalIds: string[]): Promise<Map<string, ActivityFeedback>>
}
