import { eq } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { decryptSecret } from '../../utils/crypto'
import { getAthlete, type IntervalsIcuCredentials } from '../sync/intervalsIcu'
import { loadAthleteTimezone } from '../../utils/athlete-tz'
import { localTodayIso } from '../../utils/date-tz'
import { loadThresholdTimeline, thresholdsAt } from '../load/thresholds'
import { sportSettingsFromIntervals, sportSettingsFromThresholds, type AppZoneBand } from '~~/shared/workout/resolve'
import { deriveHrZones } from '~~/shared/schemas/zones'
import { computeHrSpeedModel } from './hrPace'
import type { AthleteWorkoutSettings, WorkoutSport } from '~~/shared/workout/types'

/**
 * The athlete's intervals.icu sport settings (FTP, LTHR, threshold pace,
 * zones) for the workout builder. intervals resolves the device targets from
 * ITS settings, not ours, so the preview must use the same numbers. Fetched
 * live (cached for a few minutes), falling back to the athlete snapshot stored
 * at connect/sync time. Athletes without intervals.icu (Garmin-only) get the
 * app's own thresholds and zones instead (source 'app').
 */

export type ZoneCounts = { power: number; hr: number; pace: number }

export type WorkoutSettingsResult = {
  settings: AthleteWorkoutSettings
  zoneCounts: Record<WorkoutSport, ZoneCounts>
  source: 'live' | 'cached' | 'app' | 'none'
  fetchedAt: string | null
  /**
   * The app's own thresholds, for judging how hard a workout is
   * (`CheckContext.measure`). Absent when `settings` already are the app's.
   */
  measure?: AthleteWorkoutSettings | null
}

const TTL_MS = 5 * 60 * 1000
const cache = new Map<string, { at: number; value: WorkoutSettingsResult }>()

const SPORT_TYPE: Record<WorkoutSport, string> = { bike: 'Ride', run: 'Run', swim: 'Swim' }

function fromAthlete(
  athlete: Record<string, unknown> | null | undefined,
  source: WorkoutSettingsResult['source'],
  fetchedAt: string | null,
): WorkoutSettingsResult {
  const list = Array.isArray(athlete?.sportSettings) ? (athlete!.sportSettings as Array<Record<string, unknown>>) : []
  const resting = typeof athlete?.icu_resting_hr === 'number' ? athlete.icu_resting_hr : null
  const pick = (sport: WorkoutSport) =>
    list.find((s) => Array.isArray(s.types) && (s.types as unknown[]).includes(SPORT_TYPE[sport]))
  const settings = {
    bike: sportSettingsFromIntervals(pick('bike'), resting),
    run: sportSettingsFromIntervals(pick('run'), resting),
    swim: sportSettingsFromIntervals(pick('swim'), resting),
  }
  return withCounts(settings, source, fetchedAt)
}

function withCounts(
  settings: AthleteWorkoutSettings,
  source: WorkoutSettingsResult['source'],
  fetchedAt: string | null,
): WorkoutSettingsResult {
  const counts = (sport: WorkoutSport): ZoneCounts => ({
    power: settings[sport].powerZones?.length || 7,
    hr: settings[sport].hrZones?.length || 7,
    pace: settings[sport].paceZones?.length || 7,
  })
  return { settings, zoneCounts: { bike: counts('bike'), run: counts('run'), swim: counts('swim') }, source, fetchedAt }
}

const isBands = (v: unknown): v is AppZoneBand[] => Array.isArray(v) && v.length > 0

/**
 * Settings from the app's own thresholds: today's values from the threshold
 * timeline (the load engine's view: history, then Settings → Metrics, then
 * Garmin's profile) and the zones from Settings → Metrics. Null when the
 * athlete has none at all.
 */
async function loadAppSettings(userId: string): Promise<WorkoutSettingsResult | null> {
  const db = useDb()
  const [tl, tz, metricsRow] = await Promise.all([
    loadThresholdTimeline(userId),
    loadAthleteTimezone(userId, db),
    db.query.athleteMetrics.findFirst({ where: eq(schema.athleteMetrics.userId, userId) }),
  ])
  const today = localTodayIso(tz)
  const m = (metricsRow?.payload ?? {}) as Record<string, unknown>
  const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

  const build = (sport: WorkoutSport) => {
    const t = thresholdsAt(tl, today, sport)
    const hrZones = isBands(m.hrZones)
      ? m.hrZones
      : deriveHrZones(t.maxHr, m as Parameters<typeof deriveHrZones>[1])
    return sportSettingsFromThresholds(sport, {
      ftp: t.ftpWatts,
      lthr: t.lthr,
      maxHr: t.maxHr,
      restingHr: t.restingHr,
      thresholdSecs: sport === 'run' ? t.runThresholdSecPerKm : sport === 'swim' ? t.swimCssSecPer100m : null,
      hrZones,
      powerZones: isBands(m.powerZones) ? m.powerZones : null,
      paceZones: isBands(m.paceZones) ? m.paceZones : null,
      paceZonesThresholdSecs: num(m.thresholdPacePerKmSeconds),
    })
  }
  const settings = { bike: build('bike'), run: build('run'), swim: build('swim') }
  const any = Object.values(settings).some((s) => s.ftp || s.thresholdPace || s.lthr || s.hrZones)
  return any ? withCounts(settings, 'app', new Date().toISOString()) : null
}

export async function loadIntervalsCreds(userId: string): Promise<IntervalsIcuCredentials | null> {
  const config = await useDb().query.intervalsIcuConfig.findFirst({
    where: eq(schema.intervalsIcuConfig.userId, userId),
  })
  if (!config?.athleteId || !config.apiKeyEncrypted || !config.connected) return null
  return { athleteId: config.athleteId, apiKey: decryptSecret(config.apiKeyEncrypted) }
}

export async function getWorkoutSettings(
  userId: string,
  opts: { fresh?: boolean } = {},
): Promise<WorkoutSettingsResult> {
  const hit = cache.get(userId)
  if (hit && !opts.fresh && Date.now() - hit.at < TTL_MS) return hit.value
  let value = await loadSettings(userId)
  if (value.source === 'none') value = (await loadAppSettings(userId)) ?? value
  else if (value.source !== 'app') {
    try {
      value.measure = (await loadAppSettings(userId))?.settings ?? null
    } catch (err) {
      console.warn(`[workouts] user=${userId} app thresholds failed:`, err)
    }
  }
  try {
    const tz = await loadAthleteTimezone(userId)
    value.settings.run.hrSpeedModel = await computeHrSpeedModel(userId, tz)
  } catch (err) {
    console.warn(`[workouts] user=${userId} HR→pace fit failed:`, err)
  }
  if (value.source === 'live') cache.set(userId, { at: Date.now(), value })
  return value
}

async function loadSettings(userId: string): Promise<WorkoutSettingsResult> {
  const db = useDb()
  const config = await db.query.intervalsIcuConfig.findFirst({
    where: eq(schema.intervalsIcuConfig.userId, userId),
  })
  if (!config?.athleteId || !config.apiKeyEncrypted || !config.connected) {
    return fromAthlete(config?.athleteInfo ?? null, config?.athleteInfo ? 'cached' : 'none', null)
  }

  try {
    const athlete = (await getAthlete({
      athleteId: config.athleteId,
      apiKey: decryptSecret(config.apiKeyEncrypted),
    })) as Record<string, unknown>
    // Never persist the athlete's own API key, which the profile echoes back.
    const snapshot = { ...athlete }
    delete snapshot.icu_api_key
    await db
      .update(schema.intervalsIcuConfig)
      .set({ athleteInfo: snapshot })
      .where(eq(schema.intervalsIcuConfig.userId, userId))
    return fromAthlete(snapshot, 'live', new Date().toISOString())
  } catch (err) {
    console.warn(`[workouts] user=${userId} live sport settings failed, using snapshot:`, err)
    return fromAthlete(config.athleteInfo ?? null, config.athleteInfo ? 'cached' : 'none', null)
  }
}
