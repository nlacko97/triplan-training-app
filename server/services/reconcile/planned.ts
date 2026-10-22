import {
  indexOverrides,
  isSoftDeleted,
  mergePlanSessions,
  sessionOverrideKey,
  type MergeableSessionRow,
  type SessionMoveRow,
  type SessionOverrideRow,
} from '../../utils/plan-merge'
import type { PlannedSessionInput } from './engine'

/**
 * Pure step between the DB rows and the engine: applies custom-workout
 * overrides (type/duration/target, soft-deletes) and schedule moves, then keeps
 * only sessions whose *effective* date falls in [windowStart, windowEnd].
 * Callers must pass every plan session (not a date-filtered subset) so a
 * session moved into the window from outside is still seen.
 */
export function buildReconcilePlanned(
  sessionRows: MergeableSessionRow[],
  overrideRows: SessionOverrideRow[],
  moveRows: SessionMoveRow[],
  window: { start: string; end: string },
): {
  planned: PlannedSessionInput[]
  /** Engine session keys (`${sessionKey}_${week}`) soft-deleted via overrides. */
  deletedKeys: Set<string>
  /** Engine session keys whose effective date is after the window. */
  futureKeys: Set<string>
} {
  const overrideByKey = indexOverrides(overrideRows)
  const deletedKeys = new Set<string>()
  for (const s of sessionRows) {
    if (isSoftDeleted(overrideByKey.get(sessionOverrideKey(s.sessionKey, s.weekNumber)))) {
      deletedKeys.add(`${s.sessionKey}_${s.weekNumber}`)
    }
  }

  const futureKeys = new Set<string>()
  const planned: PlannedSessionInput[] = []
  for (const s of mergePlanSessions(sessionRows, overrideRows, moveRows)) {
    if (s.type === 'rest') continue
    if (s.scheduledDate > window.end) {
      futureKeys.add(`${s.sessionKey}_${s.weekNumber}`)
      continue
    }
    if (s.scheduledDate < window.start) continue
    const distanceKm = typeof s.target.distanceKm === 'number' ? s.target.distanceKm : null
    planned.push({
      sessionId: s.sessionKey,
      weekNumber: s.weekNumber,
      sessionDate: s.scheduledDate,
      type: s.type,
      title: s.title,
      plannedDurationMin: s.durationMin,
      plannedDistanceKm: distanceKm,
    })
  }

  return { planned, deletedKeys, futureKeys }
}
