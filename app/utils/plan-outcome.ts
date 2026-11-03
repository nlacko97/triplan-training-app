import type { ApiPlanSession, ApiSessionLogEntry } from '~~/shared/schemas/plan'
import type { SessionOutcome } from '~~/server/services/review/types'

/**
 * How a planned session went, in the same vocabulary as the activity page's
 * plan-vs-actual chart: on target / under (cut short) / over (easy done too
 * hard) / missed. The weekly review engine (server/services/review) is the
 * judge; `fallbackVerdict` covers the moment before its numbers arrive.
 */
export type Verdict = 'hit' | 'under' | 'over' | 'missed' | 'skipped' | 'pending'

export const VERDICT: Record<Verdict, { label: string; color: string }> = {
  hit: { label: 'On target', color: 'var(--positive)' },
  under: { label: 'Cut short', color: 'var(--warn)' },
  over: { label: 'Too hard', color: 'var(--danger)' },
  missed: { label: 'Missed', color: 'var(--danger)' },
  skipped: { label: 'Skipped', color: 'var(--mute-2)' },
  pending: { label: 'Planned', color: 'var(--mute)' },
}

export function outcomeVerdict(o: SessionOutcome, log: ApiSessionLogEntry | null | undefined): Verdict {
  if (o.status === 'completed') return o.intensityCreep ? 'over' : 'hit'
  if (o.status === 'partial') return 'under'
  if (o.status === 'missed') return log?.status === 'skipped' ? 'skipped' : 'missed'
  return 'pending'
}

/** Logs only (manual or synced), no review: done, skipped, or missed once the day is over. */
export function fallbackVerdict(s: ApiPlanSession, log: ApiSessionLogEntry | null | undefined, todayIso: string): Verdict {
  if (log?.status === 'skipped') return 'skipped'
  if (log?.status === 'completed') {
    const actual = log.actualDurationMin
    return actual != null && s.durationMin && actual / s.durationMin < 0.6 ? 'under' : 'hit'
  }
  return s.scheduledDate < todayIso ? 'missed' : 'pending'
}

/** Share of the planned block that was done (0–1), for a partial fill. */
export function doneShare(verdict: Verdict, plannedMin: number | null, actualMin: number | null): number {
  if (verdict === 'hit' || verdict === 'over') return 1
  if (verdict !== 'under') return 0
  if (!plannedMin || actualMin == null) return 0.5
  return Math.max(0.08, Math.min(1, actualMin / plannedMin))
}

export function fmtMinutes(min: number | null | undefined): string {
  if (!min || min <= 0) return '0m'
  const m = Math.round(min)
  if (m < 60) return `${m}m`
  return `${Math.floor(m / 60)}h${String(m % 60).padStart(2, '0')}`
}
