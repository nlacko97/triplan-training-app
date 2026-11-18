import { and, eq, or } from 'drizzle-orm'
import { requireAuth } from '../../../utils/require-auth'
import { useDb, schema } from '../../../db/client'
import { liveWorkouts } from '../../../utils/workouts'
import type { Activity } from '../../../services/sync/normalize'
import { trackSessionSummary, type TrackFix } from '~~/shared/track/fix'
import type {
  ActivityDetailResponse,
  ActivityExtras,
  ActivityPlanMatch,
} from '../../../services/replay/types'

function num(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v)
  return null
}
function posNum(v: unknown): number | null {
  const n = num(v)
  return n !== null && n > 0 ? n : null
}
function numArray(v: unknown): number[] | null {
  if (!Array.isArray(v) || v.length === 0) return null
  const out = v.map(num)
  return out.every((x) => x !== null) ? (out as number[]) : null
}

/**
 * Fields the detail page wants that the normalized payload doesn't carry,
 * lifted from the stored raw intervals.icu activity. Elevation-source fields
 * are read defensively from the payload (the data layer adds them).
 */
function extrasFrom(raw: Record<string, unknown>, payload: Record<string, unknown>): ExtrasOut {
  const ach = Array.isArray(raw.icu_achievements) ? (raw.icu_achievements as Record<string, unknown>[]) : []
  const ftpAch = ach.find((a) => a?.type === 'FTP_UP')
  const summary = Array.isArray(raw.interval_summary)
    ? (raw.interval_summary as unknown[]).filter((x): x is string => typeof x === 'string')
    : null
  const stops = Array.isArray(raw.recording_stops) ? raw.recording_stops.length : null
  const src = payload.elevationSource
  return {
    kj: posNum(raw.icu_joules) !== null ? Math.round(posNum(raw.icu_joules)! / 1000) : null,
    variabilityIndex: posNum(raw.icu_variability_index),
    avgTempC: num(raw.average_temp),
    minTempC: num(raw.min_temp),
    maxTempC: num(raw.max_temp),
    carbsUsedG: posNum(raw.carbs_used),
    poolLengthM: posNum(raw.pool_length),
    lengths: posNum(raw.lengths),
    lapCount: posNum(raw.icu_lap_count),
    coastingSec: posNum(raw.coasting_time),
    thresholdSpeed: posNum(raw.threshold_pace),
    powerZonesPct: numArray(raw.icu_power_zones),
    hrZonesBpm: numArray(raw.icu_hr_zones),
    intervalSummary: summary && summary.length ? summary : null,
    ftpUp: ftpAch
      ? { watts: posNum(ftpAch.watts) ?? posNum(raw.icu_pm_ftp) ?? 0, delta: num(raw.icu_rolling_ftp_delta) }
      : null,
    powerMeter: typeof raw.power_meter === 'string' ? raw.power_meter : null,
    stops,
    elevationLossM: posNum(payload.elevationLossM) ?? posNum(raw.total_elevation_loss),
    elevationSource: src === 'device' || src === 'intervals' ? src : null,
    elevationGainIntervalsM: posNum(payload.elevationGainIntervalsM),
  }
}
type ExtrasOut = ActivityExtras

/**
 * The planned session (active plan) this activity was reconciled with, if
 * any — resolved here so the page never has to download the whole plan.
 * Custom-workout overrides (edits, coach soft-deletes) are applied.
 */
async function findPlanMatch(userId: string, externalId: string): Promise<ActivityPlanMatch | null> {
  const db = useDb()
  const plan = await db.query.trainingPlans.findFirst({
    columns: { id: true },
    where: and(eq(schema.trainingPlans.userId, userId), eq(schema.trainingPlans.status, 'active')),
  })
  if (!plan) return null
  const m = await db.query.reconciliationMatches.findFirst({
    where: and(
      eq(schema.reconciliationMatches.userId, userId),
      eq(schema.reconciliationMatches.planId, plan.id),
      or(
        eq(schema.reconciliationMatches.primaryWorkoutId, externalId),
        eq(schema.reconciliationMatches.secondaryWorkoutId, externalId),
      ),
    ),
  })
  if (!m || m.weekNumber == null) return null
  const key = m.sessionKey.replace(/_\d+$/, '')
  const [sess, override] = await Promise.all([
    db.query.planSessions.findFirst({
      where: and(
        eq(schema.planSessions.planId, plan.id),
        eq(schema.planSessions.weekNumber, m.weekNumber),
        eq(schema.planSessions.sessionKey, key),
      ),
    }),
    db.query.customWorkouts.findFirst({
      where: and(
        eq(schema.customWorkouts.planId, plan.id),
        eq(schema.customWorkouts.weekNumber, m.weekNumber),
        eq(schema.customWorkouts.sessionKey, key),
      ),
    }),
  ])
  if (!sess) return null
  const o = (override?.payload ?? {}) as Record<string, unknown>
  if (o.deleted === true) return null
  const target = ((o.target as Record<string, unknown> | undefined) ?? sess.target ?? {}) as Record<string, unknown>
  const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
  return {
    title: typeof o.title === 'string' ? o.title : sess.title,
    type: typeof o.type === 'string' ? o.type : sess.type,
    durationMin: 'durationMin' in o ? (num(o.durationMin) ?? null) : sess.durationMin,
    scheduledDate: sess.scheduledDate,
    weekNumber: m.weekNumber,
    status: m.status,
    confidence: m.confidence != null ? m.confidence / 1000 : null,
    target: {
      zone: str(target.zone),
      power: str(target.power),
      pacePerKm: str(target.pacePerKm),
      heartRate: str(target.heartRate),
      distanceKm: num(target.distanceKm) ?? undefined,
      rpe: num(target.rpe) ?? undefined,
      intervals: str(target.intervals),
    },
  }
}

export default defineEventHandler(async (event): Promise<ActivityDetailResponse> => {
  const user = requireAuth(event)
  const externalId = getRouterParam(event, 'id')
  if (!externalId) {
    throw createError({ statusCode: 400, statusMessage: 'Missing activity id' })
  }
  const db = useDb()
  const row = await db.query.intervalsIcuWorkouts.findFirst({
    where: and(
      eq(schema.intervalsIcuWorkouts.userId, user.id),
      eq(schema.intervalsIcuWorkouts.externalId, externalId),
      liveWorkouts(),
    ),
  })
  if (!row) {
    throw createError({ statusCode: 404, statusMessage: 'Activity not found' })
  }
  const payload = row.payload as Record<string, unknown>
  // Plan lookup is best-effort: a plan-side hiccup must never 500 the activity.
  const planMatch = await findPlanMatch(user.id, externalId).catch(() => null)
  return {
    activity: {
      id: row.id,
      ...(payload as unknown as Activity),
    },
    extras: extrasFrom((row.raw ?? {}) as Record<string, unknown>, payload),
    planMatch,
    trackSession: trackSessionSummary(row.trackFix as unknown as TrackFix | null),
  }
})
