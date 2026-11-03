import { eq } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { decryptSecret } from '../../utils/crypto'
import { getAthlete, type IntervalsIcuCredentials } from '../sync/intervalsIcu'
import { sportSettingsFromIntervals } from '~~/shared/workout/resolve'
import { computeHrSpeedModel } from './hrPace'
import type { AthleteWorkoutSettings, WorkoutSport } from '~~/shared/workout/types'

/**
 * The athlete's intervals.icu sport settings (FTP, LTHR, threshold pace,
 * zones) for the workout builder. intervals resolves the device targets from
 * ITS settings, not ours, so the preview must use the same numbers. Fetched
 * live (cached for a few minutes), falling back to the athlete snapshot stored
 * at connect/sync time.
 */

export type ZoneCounts = { power: number; hr: number; pace: number }

export type WorkoutSettingsResult = {
  settings: AthleteWorkoutSettings
  zoneCounts: Record<WorkoutSport, ZoneCounts>
  source: 'live' | 'cached' | 'none'
  fetchedAt: string | null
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
  const counts = (sport: WorkoutSport): ZoneCounts => ({
    power: settings[sport].powerZones?.length || 7,
    hr: settings[sport].hrZones?.length || 7,
    pace: settings[sport].paceZones?.length || 7,
  })
  return { settings, zoneCounts: { bike: counts('bike'), run: counts('run'), swim: counts('swim') }, source, fetchedAt }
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
  const value = await loadSettings(userId)
  try {
    const tz = (await useDb().query.intervalsIcuConfig.findFirst({
      where: eq(schema.intervalsIcuConfig.userId, userId),
      columns: { timezone: true },
    }))?.timezone ?? null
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
