import { z } from 'zod/v4'
import type { CoachTool, ToolContext, ToolKind } from './types'
import { getActivities } from './tools/activities'
import { getActivityDetail } from './tools/activityDetail'
import { getActivitySegments } from './tools/activitySegments'
import { getSwimSets } from './tools/swimSets'
import { getWellnessTrend } from './tools/wellness'
import { getFitness } from './tools/fitness'
import { getWeekPlan } from './tools/weekPlan'
import { getThresholds } from './tools/thresholds'
import { findSimilarSessions } from './tools/similar'
import { getNotes } from './tools/notes'
import { searchLearnTool } from './tools/learn'
import { proposeNote, proposeThresholdUpdate, proposeWeek } from './tools/proposals'
import { checkWorkoutTool, draftSessionEdit, draftWeek, getPlannedWorkout } from './tools/workouts'
import { proposePlanChanges } from './tools/planChanges'

export const COACH_TOOLS: CoachTool[] = [
  getActivities,
  getActivityDetail,
  getActivitySegments,
  getSwimSets,
  getWellnessTrend,
  getFitness,
  getWeekPlan,
  getThresholds,
  findSimilarSessions,
  getNotes,
  searchLearnTool,
  getPlannedWorkout,
  checkWorkoutTool,
  draftWeek,
  draftSessionEdit,
  proposeNote,
  proposeThresholdUpdate,
  proposeWeek,
  proposePlanChanges,
] as CoachTool[]

export function toolsOfKind(...kinds: ToolKind[]): CoachTool[] {
  return COACH_TOOLS.filter((t) => kinds.includes(t.kind))
}

export function findTool(name: string): CoachTool | undefined {
  return COACH_TOOLS.find((t) => t.name === name)
}

export type ToolResult = { ok: true; output: unknown } | { ok: false; error: string }

/**
 * Run a tool call from any provider: validates the arguments against the
 * tool's schema, runs the handler, and turns failures into an error result
 * the model can read and recover from (never a thrown 500).
 */
export async function runTool(name: string, args: unknown, ctx: ToolContext, allowed = COACH_TOOLS): Promise<ToolResult> {
  const tool = allowed.find((t) => t.name === name)
  if (!tool) return { ok: false, error: `Unknown tool "${name}". Available: ${allowed.map((t) => t.name).join(', ')}` }
  const parsed = tool.input.safeParse(args ?? {})
  if (!parsed.success) return { ok: false, error: `Invalid arguments for ${name}: ${z.prettifyError(parsed.error)}` }
  try {
    const output = await tool.handler(parsed.data, ctx)
    if (output && typeof output === 'object' && 'error' in output && typeof output.error === 'string') {
      return { ok: false, error: output.error }
    }
    return { ok: true, output }
  } catch (err) {
    return { ok: false, error: `${name} failed: ${err instanceof Error ? err.message : String(err)}` }
  }
}
