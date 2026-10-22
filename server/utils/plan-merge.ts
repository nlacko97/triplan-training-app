/**
 * Pure merge of plan_sessions rows with the two edit layers that sit on top of
 * them:
 *
 *  - `custom_workouts` payload overrides keyed by (sessionKey, weekNumber).
 *    Overridden fields win; `deleted: true` is a coach soft-delete and drops
 *    the session entirely.
 *  - `session_schedule_overrides` moves keyed by (sessionKey, weekNumber).
 *    Applied to `source: 'plan'` rows only — custom rows update their own
 *    scheduledDate in place.
 *
 * Mirrors the merge in server/api/plan/active.get.ts (same field semantics,
 * including null overrides falling back to the base value) so both the plan UI
 * and reconciliation see the same effective plan. No DB access — callers load
 * the rows.
 */

export type MergeableSessionRow = {
  sessionKey: string
  weekNumber: number
  source: string
  scheduledDate: string
  dayOfWeek?: number
  type: string
  title: string
  description?: string | null
  durationMin: number | null
  target?: unknown
}

export type SessionOverrideRow = {
  sessionKey: string
  weekNumber: number
  payload: unknown
}

export type SessionMoveRow = {
  sessionKey: string
  weekNumber: number
  newDate: string
}

export type MergedSession<T extends MergeableSessionRow> = Omit<
  T,
  'type' | 'title' | 'description' | 'durationMin' | 'target' | 'scheduledDate' | 'dayOfWeek'
> & {
  type: string
  title: string
  description: string | null
  durationMin: number | null
  target: Record<string, unknown>
  scheduledDate: string
  dayOfWeek: number | undefined
  /** Date the session had before any schedule move. */
  originalDate: string
  moved: boolean
  /** True when a plan row carries an override or move (custom rows never do). */
  overridden: boolean
}

export function sessionOverrideKey(sessionKey: string, weekNumber: number): string {
  return `${sessionKey}:${weekNumber}`
}

/** ISO day of week (Mon=1 … Sun=7) for a YYYY-MM-DD date. */
export function isoDayOfWeek(isoDate: string): number {
  const js = new Date(`${isoDate}T00:00:00Z`).getUTCDay()
  return js === 0 ? 7 : js
}

export function indexOverrides(rows: SessionOverrideRow[]): Map<string, Record<string, unknown>> {
  const out = new Map<string, Record<string, unknown>>()
  for (const o of rows) {
    out.set(
      sessionOverrideKey(o.sessionKey, o.weekNumber),
      (o.payload ?? {}) as Record<string, unknown>,
    )
  }
  return out
}

export function indexMoves(rows: SessionMoveRow[]): Map<string, string> {
  const out = new Map<string, string>()
  for (const m of rows) out.set(sessionOverrideKey(m.sessionKey, m.weekNumber), m.newDate)
  return out
}

/** True when the override payload soft-deletes the session. */
export function isSoftDeleted(override: Record<string, unknown> | undefined): boolean {
  return override?.deleted === true
}

/**
 * Apply overrides + moves to session rows. Soft-deleted sessions are dropped.
 * Output is sorted by effective scheduledDate (stable for equal dates).
 */
export function mergePlanSessions<T extends MergeableSessionRow>(
  rows: T[],
  overrides: SessionOverrideRow[],
  moves: SessionMoveRow[],
): MergedSession<T>[] {
  const overrideByKey = indexOverrides(overrides)
  const moveByKey = indexMoves(moves)

  const merged: MergedSession<T>[] = []
  for (const s of rows) {
    const key = sessionOverrideKey(s.sessionKey, s.weekNumber)
    const override = overrideByKey.get(key)
    if (isSoftDeleted(override)) continue

    const baseTarget = (s.target ?? {}) as Record<string, unknown>
    const baseDescription = s.description ?? null

    let type = s.type
    let title = s.title
    let description = baseDescription
    let durationMin = s.durationMin
    let target = baseTarget
    if (override) {
      if (typeof override.type === 'string') type = override.type
      if (typeof override.title === 'string') title = override.title
      if ('description' in override) {
        description = (override.description as string | null | undefined) ?? baseDescription
      }
      if ('durationMin' in override) {
        durationMin = (override.durationMin as number | null | undefined) ?? s.durationMin
      }
      if (override.target && typeof override.target === 'object') {
        target = override.target as Record<string, unknown>
      }
    }

    const moveDate = moveByKey.get(key)
    const scheduledDate = s.source === 'plan' && moveDate ? moveDate : s.scheduledDate
    const moved = scheduledDate !== s.scheduledDate
    const dayOfWeek = moved ? isoDayOfWeek(scheduledDate) : s.dayOfWeek

    merged.push({
      ...s,
      type,
      title,
      description,
      durationMin,
      target,
      scheduledDate,
      dayOfWeek,
      originalDate: s.scheduledDate,
      moved,
      overridden: (Boolean(override) || Boolean(moveDate)) && s.source === 'plan',
    })
  }

  merged.sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate))
  return merged
}
