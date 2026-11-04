import { eq, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { loadAthleteToday } from '../../utils/athlete-tz'
import { loadFitnessSeries } from '../insights/fitness'
import { buildRecords } from '../records/build'
import type { WrappedData } from '~~/shared/schemas/wrapped'
import { computeWrapped, type WrappedActivity, type WrappedInput } from './compute'

const P = schema.intervalsIcuWorkouts.payload
// Only the fields the recap reads, not each activity's full payload.
const leanPayload = sql<Record<string, unknown>>`jsonb_build_object(
  'sport', ${P}->'sport', 'rawSport', ${P}->'rawSport', 'title', ${P}->'title', 'startTime', ${P}->'startTime',
  'movingTimeSec', ${P}->'movingTimeSec', 'durationSec', ${P}->'durationSec',
  'elapsedTimeSec', ${P}->'elapsedTimeSec', 'distanceM', ${P}->'distanceM',
  'elevationGainM', ${P}->'elevationGainM', 'trainingLoad', ${P}->'trainingLoad',
  'isRace', ${P}->'isRace', 'feel', ${P}->'feel')`

const numOrNull = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null)

/** Loads everything computeWrapped needs for one athlete and calendar year. */
export async function loadWrappedInput(userId: string, year: number): Promise<WrappedInput> {
  const db = useDb()
  const today = await loadAthleteToday(userId, db)
  const from = `${year}-01-01`
  const yearEnd = `${year}-12-31`
  const to = today < yearEnd ? today : yearEnd

  const W = schema.intervalsIcuWorkouts
  const [rows, raceRows, fitness, records] = await Promise.all([
    db
      .select({ externalId: W.externalId, date: W.workoutDate, payload: leanPayload })
      .from(W)
      .where(sql`${userLiveWorkouts(userId)} and ${W.workoutDate} >= ${from} and ${W.workoutDate} <= ${yearEnd}`),
    db.query.races.findMany({ where: eq(schema.races.userId, userId) }),
    from <= to ? loadFitnessSeries(userId, from, to).catch(() => []) : Promise.resolve([]),
    // Best-effort: intervals.icu curves can be unreachable; the recap just has no PR slide then.
    buildRecords(userId)
      .then((r) => r.records)
      .catch(() => []),
  ])

  const activities: WrappedActivity[] = rows
    .filter((r) => r.date)
    .map((r) => {
      const p = r.payload
      return {
        externalId: r.externalId,
        date: String(r.date),
        startTime: typeof p.startTime === 'string' ? p.startTime : null,
        sport: typeof p.sport === 'string' ? p.sport : 'other',
        rawSport: typeof p.rawSport === 'string' ? p.rawSport : null,
        title: typeof p.title === 'string' ? p.title : '',
        movingTimeSec: numOrNull(p.movingTimeSec),
        durationSec: numOrNull(p.durationSec),
        elapsedTimeSec: numOrNull(p.elapsedTimeSec),
        distanceM: numOrNull(p.distanceM),
        elevationGainM: numOrNull(p.elevationGainM),
        trainingLoad: numOrNull(p.trainingLoad),
        isRace: typeof p.isRace === 'boolean' ? p.isRace : null,
        feel: numOrNull(p.feel),
      }
    })

  return {
    year,
    today,
    activities,
    races: raceRows.map((r) => ({ name: r.name, date: String(r.raceDate), distance: r.distance, location: r.location })),
    fitness: fitness.filter((p) => !p.isProjection).map((p) => ({ date: p.date, ctl: p.ctl })),
    records,
  }
}

export async function loadWrapped(userId: string, year: number): Promise<WrappedData> {
  return computeWrapped(await loadWrappedInput(userId, year))
}
