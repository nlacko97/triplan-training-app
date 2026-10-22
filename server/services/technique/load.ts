import { and, asc, eq, gte } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { addDaysIso, localTodayIso } from '../../utils/date-tz'
import type { Activity } from '../sync/normalize'
import type { FitSummary } from '../sync/fitSummary'
import type { ActivityFormResponse, FormMetricKey, TechniqueResponse } from '../../../shared/technique'
import {
  balanceStats,
  buildBikeRows,
  buildRunRows,
  buildSweatRows,
  buildSwimRows,
  deviceWeeks,
  lapsOf,
  METRICS,
  paceAdjust,
  runDrift,
  techniqueInsights,
  weeklyForm,
  type ActivityInput,
} from './analysis'
import { median, nums } from './stats'

export async function userToday(userId: string): Promise<string> {
  const cfg = await useDb().query.intervalsIcuConfig.findFirst({
    where: eq(schema.intervalsIcuConfig.userId, userId),
    columns: { timezone: true },
  })
  return localTodayIso(cfg?.timezone)
}

export async function loadActivities(userId: string, fromIso: string): Promise<ActivityInput[]> {
  const W = schema.intervalsIcuWorkouts
  const rows = await useDb()
    .select({ externalId: W.externalId, payload: W.payload, fitSummary: W.fitSummary })
    .from(W)
    .where(and(userLiveWorkouts(userId), gte(W.workoutDate, fromIso)))
    .orderBy(asc(W.workoutDate))
  return rows.map((r) => ({
    externalId: r.externalId,
    activity: r.payload as unknown as Activity,
    fit: (r.fitSummary as unknown as FitSummary | null) ?? null,
  }))
}

export async function buildTechnique(userId: string, windowDays: number): Promise<TechniqueResponse> {
  const today = await userToday(userId)
  const items = await loadActivities(userId, addDaysIso(today, -windowDays))
  const run = buildRunRows(items)
  const adjusted = paceAdjust(run, today)
  const byId = new Map(items.map((i) => [i.externalId, i]))
  const drift = run
    .map((r) => {
      const d = runDrift(lapsOf(byId.get(r.externalId)?.fit ?? null))
      return d ? { externalId: r.externalId, date: r.date, title: r.title, drift: d, distanceKm: r.distanceKm } : null
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
  const swim = buildSwimRows(items)
  const sweat = buildSweatRows(items)
  const weekly = weeklyForm(run, adjusted)
  const balance = balanceStats(run)
  return {
    today,
    windowDays,
    run: {
      rows: run,
      totalRuns: items.filter((i) => i.activity.sport === 'run').length,
      dynamicsSince: run[0]?.date ?? null,
      adjusted,
      weekly,
      balance,
      drift: drift.map(({ distanceKm: _d, ...rest }) => rest),
    },
    swim: { rows: swim },
    bike: { rows: buildBikeRows(items) },
    device: { weeks: deviceWeeks(items) },
    sweat: { rows: sweat, medianMlPerHour: median(nums(sweat.map((s) => s.mlPerHour))) },
    insights: techniqueInsights({ today, run, adjusted, drifts: drift, balance, swim, sweat, weekly }),
  }
}

const TOL_SD = 0.6 // within ±0.6 residual SD counts as "as usual"

/** Form card for one run: its dynamics vs what the athlete's own pace regression predicts. */
export async function buildActivityForm(userId: string, externalId: string): Promise<ActivityFormResponse | null> {
  const today = await userToday(userId)
  const items = await loadActivities(userId, addDaysIso(today, -270))
  const me = items.find((i) => i.externalId === externalId)
  if (!me || me.activity.sport !== 'run') return null
  const a = me.activity
  const baseline = buildRunRows(items.filter((i) => i.externalId !== externalId))
  const adjusted = paceAdjust(baseline, today)
  const pace = a.gradeAdjustedPaceSecondsPerKm ?? a.paceSecondsPerKm
  const own: Record<FormMetricKey, number | null> = {
    gct: a.groundContactMs,
    vo: a.verticalOscillationMm,
    vr: a.verticalRatioPct,
    step: a.stepLengthM,
    cadence: a.avgCadence,
    balance: a.groundContactBalancePct,
  }
  const keys: FormMetricKey[] = ['gct', 'vo', 'vr', 'step', 'cadence', 'balance']
  const metrics = keys.map((key) => {
    const def = METRICS[key]
    const adj = adjusted.find((x) => x.metric === key)
    const value = own[key]
    let expected: number | null = null
    if (key === 'balance') expected = 50
    else if (adj && pace) expected = adj.intercept + adj.slopePerMinKm * (pace / 60)
    const delta = value !== null && expected !== null ? value - expected : null
    const band = key === 'balance' ? 1 : adj ? adj.residualSd * TOL_SD : null
    let verdict: ActivityFormResponse['metrics'][number]['verdict'] = null
    if (delta !== null && band !== null && def.better !== 'neutral') {
      verdict = Math.abs(delta) <= band ? 'same' : (def.better === 'lower') === delta < 0 ? 'better' : 'worse'
    }
    return { key, label: def.label, unit: def.unit, value, expected, delta, verdict }
  })
  const laps = (lapsOf(me.fit) ?? []).map((l, i) => ({
    km: i + 1,
    paceSecPerKm: l.distanceM && l.timerSec ? Math.round(l.timerSec / (l.distanceM / 1000)) : null,
    hr: l.avgHr,
    cadence: l.avgCadence,
    gctMs: l.groundContactMs,
    voMm: l.verticalOscillationMm,
    stepM: l.stepLengthM,
    power: l.avgPower,
  }))
  return {
    externalId,
    metrics,
    laps,
    drift: runDrift(lapsOf(me.fit)),
    baselineRuns: baseline.length,
    device: {
      trainingEffectAerobic: a.trainingEffectAerobic,
      trainingEffectAnaerobic: a.trainingEffectAnaerobic,
      estSweatLossMl: a.estSweatLossMl,
      avgRespirationBpm: a.avgRespirationBpm,
      avgTempC: a.avgTempC,
    },
  }
}
