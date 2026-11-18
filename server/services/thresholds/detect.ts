import { and, eq, gte, desc } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { decryptSecret } from '../../utils/crypto'
import { userLiveWorkouts } from '../../utils/workouts'
import { loadAthleteTimezone } from '../../utils/athlete-tz'
import { localDateIso } from '../../utils/date-tz'
import type { IntervalsIcuCredentials } from '../sync/intervalsIcu'
import { estimateCss, estimateFtp, estimateLthr, estimateRunThreshold } from './estimators'
import { intervalsSource, type ThresholdSource } from './source'
import { garminThresholdSource } from './garminSource'
import { isWorseDirection, materialDelta, staleWorse, type ThresholdMetric } from './math'
import type { StoredMetrics, ThresholdEstimate, ThresholdEvidence, WorkoutLite } from './types'
import type { TrackFix } from '~~/shared/track/fix'

const DAY_MS = 86_400_000
const LOOKBACK_DAYS = 90

/** Stored LTHR = top of HR zone 4, else the Friel 92%-of-max approximation. */
export function storedLthr(m: StoredMetrics): { value: number | null; derived: boolean } {
  if (m.hrZone4Bpm) return { value: m.hrZone4Bpm, derived: false }
  if (m.maxHr) return { value: Math.round(m.maxHr * 0.92), derived: true }
  return { value: null, derived: false }
}

/**
 * When the stored value was set. Run pace: the newest testing_history row
 * carrying that same value (a test, or an accepted suggestion), else the last
 * metrics update (a hand edit leaves no history row).
 */
function storedFor(metric: ThresholdMetric, m: StoredMetrics, updatedAt: Date | null, runTests: { value: number; testedAt: Date }[] = []) {
  switch (metric) {
    case 'ftp':
      return { value: m.ftpWatts ?? null, date: m.ftpTestDate ?? null }
    case 'css':
      return { value: m.cssSecondsPer100m ?? null, date: m.cssTestDate ?? null }
    case 'run_threshold_pace': {
      const value = m.thresholdPacePerKmSeconds ?? null
      const test = value !== null ? runTests.find((t) => t.value === Math.round(value)) : undefined
      const when = test?.testedAt ?? updatedAt
      return { value, date: when ? when.toISOString().slice(0, 10) : null }
    }
    case 'lthr':
      return { value: storedLthr(m).value, date: updatedAt ? updatedAt.toISOString().slice(0, 10) : null }
  }
}

export type DetectedThreshold = {
  metric: ThresholdMetric
  currentValue: number | null
  proposedValue: number
  confidence: ThresholdEstimate['confidence']
  evidence: ThresholdEvidence
  /** True when the gap clears the proposal threshold. */
  material: boolean
}

export type DetectionResult = {
  userId: string
  estimates: DetectedThreshold[]
  stored: StoredMetrics
  connected: boolean
  /** Where curves / laps / streams came from; null when neither is connected. */
  source: ThresholdSource['kind'] | null
}

async function loadWorkouts(userId: string, today: string): Promise<WorkoutLite[]> {
  const db = useDb()
  const from = new Date(Date.parse(today) - LOOKBACK_DAYS * DAY_MS).toISOString().slice(0, 10)
  const rows = await db
    .select({
      externalId: schema.intervalsIcuWorkouts.externalId,
      workoutDate: schema.intervalsIcuWorkouts.workoutDate,
      sportType: schema.intervalsIcuWorkouts.sportType,
      payload: schema.intervalsIcuWorkouts.payload,
      poolLength: schema.intervalsIcuWorkouts.raw,
      source: schema.intervalsIcuWorkouts.source,
      trackFix: schema.intervalsIcuWorkouts.trackFix,
    })
    .from(schema.intervalsIcuWorkouts)
    .where(and(userLiveWorkouts(userId), gte(schema.intervalsIcuWorkouts.workoutDate, from)))
    .orderBy(desc(schema.intervalsIcuWorkouts.workoutDate))
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)
  return rows.map((r) => {
    const p = r.payload as Record<string, unknown>
    const raw = r.poolLength as Record<string, unknown> | null
    return {
      externalId: r.externalId,
      workoutDate: r.workoutDate,
      sportType: r.sportType,
      rawType: typeof raw?.type === 'string' ? raw.type : null,
      title: typeof p.title === 'string' ? p.title : '',
      durationSec: num(p.movingTimeSec) ?? num(p.durationSec),
      avgHr: num(p.avgHr),
      maxHr: num(p.maxHr),
      estimatedFtp: num(p.estimatedFtp),
      isTrainer: typeof p.isTrainer === 'boolean' ? p.isTrainer : null,
      isRace: typeof p.isRace === 'boolean' ? p.isRace : null,
      // Garmin rows have no intervals raw: the FIT summary's pool length instead.
      poolLength: r.source === 'garmin' ? num(p.swimPoolLengthM) : num(raw?.pool_length),
      trackFix: (r.trackFix as unknown as TrackFix | null) ?? null,
    }
  })
}

export async function loadCreds(userId: string): Promise<IntervalsIcuCredentials | null> {
  const db = useDb()
  const c = await db.query.intervalsIcuConfig.findFirst({ where: eq(schema.intervalsIcuConfig.userId, userId) })
  if (!c?.athleteId || !c.apiKeyEncrypted) return null
  try {
    return { athleteId: c.athleteId, apiKey: decryptSecret(c.apiKeyEncrypted) }
  } catch {
    return null
  }
}

/** intervals.icu when connected, else the Garmin files of a Garmin-only athlete, else nothing. */
async function loadSource(userId: string, today: string): Promise<ThresholdSource | null> {
  const creds = await loadCreds(userId)
  if (creds) return intervalsSource(creds)
  const [garmin] = await useDb()
    .select({ id: schema.intervalsIcuWorkouts.id })
    .from(schema.intervalsIcuWorkouts)
    .where(and(userLiveWorkouts(userId), eq(schema.intervalsIcuWorkouts.source, 'garmin')))
    .limit(1)
  return garmin ? garminThresholdSource(userId, today) : null
}

/** Max HR from the profile, else Garmin's own HR zone setup (export or API). */
async function loadMaxHrHint(userId: string): Promise<number | null> {
  const db = useDb()
  const [profile, garmin] = await Promise.all([
    db.query.athleteProfiles.findFirst({ where: eq(schema.athleteProfiles.userId, userId) }),
    db.query.garminConfig.findFirst({ where: eq(schema.garminConfig.userId, userId) }),
  ])
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)
  const zones = (garmin?.hrZones ?? []) as Array<Record<string, unknown>>
  const z = zones.find((x) => x.sport === 'DEFAULT') ?? zones[0]
  return n((profile?.payload as Record<string, unknown> | undefined)?.maxHr) ?? n(z?.maxHeartRateUsed)
}

/** Compute estimates in memory — writes nothing. */
export async function computeThresholds(userId: string, now = new Date()): Promise<DetectionResult> {
  const db = useDb()
  const today = localDateIso(now, await loadAthleteTimezone(userId, db))
  const row = await db.query.athleteMetrics.findFirst({ where: eq(schema.athleteMetrics.userId, userId) })
  const stored = (row?.payload ?? {}) as StoredMetrics
  const T = schema.testingHistory
  const runTests = await db
    .select({ value: T.value, testedAt: T.testedAt })
    .from(T)
    .where(and(eq(T.userId, userId), eq(T.testType, 'run_threshold_pace')))
    .orderBy(desc(T.createdAt))
  const source = await loadSource(userId, today)
  const workouts = await loadWorkouts(userId, today)
  const input = { source, workouts, stored, today, maxHrHint: await loadMaxHrHint(userId) }

  // Sequential on purpose: parallel calls trip intervals.icu's rate limit, and a
  // failure in one estimator must not hide the rest.
  const settled: PromiseSettledResult<ThresholdEstimate | null>[] = []
  for (const fn of [estimateFtp, estimateRunThreshold, estimateCss, estimateLthr]) {
    settled.push(await fn(input).then((value) => ({ status: 'fulfilled' as const, value }), (reason) => ({ status: 'rejected' as const, reason })))
  }
  const estimates: DetectedThreshold[] = []
  for (const s of settled) {
    if (s.status !== 'fulfilled' || !s.value) continue
    const e = s.value
    const st = storedFor(e.metric, stored, row?.updatedAt ?? null, runTests)
    const ageDays = st.date ? Math.max(0, Math.round((now.getTime() - Date.parse(st.date)) / DAY_MS)) : null
    const flags = [...e.evidence.flags]
    if (e.metric === 'lthr' && storedLthr(stored).derived) flags.push('Stored LTHR is derived from max HR (92%), not set explicitly.')
    estimates.push({
      metric: e.metric,
      currentValue: st.value,
      proposedValue: e.value,
      confidence: e.confidence,
      // Training efforts are lower bounds, so a low-confidence estimate can't
      // justify *lowering* a stored threshold.
      // Nor can evidence the stored value already took into account.
      material:
        materialDelta(e.metric, st.value, e.value) &&
        !(e.confidence === 'low' && isWorseDirection(e.metric, st.value, e.value)) &&
        !staleWorse(e.metric, st.value, e.value, e.evidence.asOf, st.date),
      evidence: {
        ...e.evidence,
        flags,
        storedValue: st.value,
        storedDate: st.date,
        storedAgeDays: ageDays,
        delta: st.value === null ? null : e.value - st.value,
        computedAt: now.toISOString(),
      },
    })
  }
  return { userId, estimates, stored, connected: !!source, source: source?.kind ?? null }
}

/**
 * True when the athlete already said no to (about) this value: they rejected
 * it, or they accepted it and later set the metric to something else by hand
 * (the stored value has moved materially away from what they accepted).
 */
export function isSuppressed(
  est: Pick<DetectedThreshold, 'metric' | 'proposedValue' | 'currentValue'>,
  rows: { metric: string; status: string; proposedValue: number }[],
): boolean {
  const same = (r: { proposedValue: number }) => !materialDelta(est.metric, r.proposedValue, est.proposedValue)
  return rows.some(
    (r) =>
      r.metric === est.metric &&
      same(r) &&
      (r.status === 'rejected' ||
        (r.status === 'accepted' && est.currentValue !== null && materialDelta(est.metric, r.proposedValue, est.currentValue))),
  )
}

/**
 * Recompute and persist. For each metric:
 *  - not material            -> drop any stale pending suggestion
 *  - a rejected row, or an accepted one the athlete later overrode by hand,
 *    within the "same" band of the new value -> stay silent (isSuppressed)
 *  - otherwise upsert the single pending row for the metric.
 */
export async function runDetection(userId: string, now = new Date()) {
  const db = useDb()
  const result = await computeThresholds(userId, now)
  const T = schema.thresholdSuggestions
  const existing = await db.select().from(T).where(eq(T.userId, userId))
  let created = 0
  let updated = 0
  let cleared = 0
  const seen = new Set<ThresholdMetric>()

  for (const est of result.estimates) {
    seen.add(est.metric)
    const pending = existing.find((r) => r.metric === est.metric && r.status === 'pending')
    const suppressed = isSuppressed(est, existing)
    if (!est.material || suppressed) {
      if (pending) {
        await db.delete(T).where(eq(T.id, pending.id))
        cleared++
      }
      continue
    }
    const values = {
      currentValue: est.currentValue,
      proposedValue: est.proposedValue,
      confidence: est.confidence,
      evidence: est.evidence as unknown as Record<string, unknown>,
    }
    if (pending) {
      await db.update(T).set(values).where(eq(T.id, pending.id))
      updated++
    } else {
      await db.insert(T).values({ userId, metric: est.metric, status: 'pending', ...values })
      created++
    }
  }
  // Estimators that produced nothing this time: drop their pending rows (evidence aged out).
  for (const r of existing) {
    if (r.status === 'pending' && !seen.has(r.metric)) {
      await db.delete(T).where(eq(T.id, r.id))
      cleared++
    }
  }
  return { ...result, created, updated, cleared }
}

/** Users with an intervals.icu or Garmin connection (for the nightly task). */
export async function connectedUserIds(): Promise<string[]> {
  const db = useDb()
  const [icu, garmin] = await Promise.all([
    db.select({ userId: schema.intervalsIcuConfig.userId, a: schema.intervalsIcuConfig.athleteId, k: schema.intervalsIcuConfig.apiKeyEncrypted }).from(schema.intervalsIcuConfig),
    db.select({ userId: schema.garminConfig.userId }).from(schema.garminConfig).where(eq(schema.garminConfig.connected, true)),
  ])
  return [...new Set([...icu.filter((r) => r.a && r.k).map((r) => r.userId), ...garmin.map((r) => r.userId)])]
}
