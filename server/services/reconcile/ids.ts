import { createTaskId, type TaskType } from './engine'

/**
 * reconciliation_tasks.id is a global text primary key, but the engine derives
 * task ids purely from the session key (`task_${type}_${sessionKey}`). LLM
 * session keys like `sat_long_ride` recur across plans *and* users, so the raw
 * engine id would collide. Persisted ids are therefore namespaced by plan id
 * (serial, so unique across users): `p${planId}:${engineId}`.
 *
 * Rows written before namespacing carry the bare engine id; `fromDbTaskId`
 * accepts both so a run can carry their status forward and GC the legacy row.
 */

const PREFIX_RE = /^p(\d+):(.+)$/

export function toDbTaskId(planId: number, engineTaskId: string): string {
  return `p${planId}:${engineTaskId}`
}

export function fromDbTaskId(dbId: string): string {
  const m = dbId.match(PREFIX_RE)
  return m?.[2] ?? dbId
}

/** Persisted id for a task of `type` on `sessionKey` (`${sessionId}_${week}`) in a plan. */
export function dbTaskIdFor(planId: number, type: TaskType, sessionKey: string): string {
  return toDbTaskId(planId, createTaskId(type, sessionKey))
}
