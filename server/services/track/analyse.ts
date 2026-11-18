import { and, desc, eq, gte, inArray, isNull, or, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { decryptSecret } from '../../utils/crypto'
import { getActivityStreams } from '../sync/intervalsIcu'
import { loadGarminStreamFields } from '../garmin/activityStreams'
import { GARMIN_EXTERNAL_PREFIX } from '../garmin/normalize'
import { applyTrackFix, buildTrackFix, TRACK_FIX_VERSION, withLane, type DistanceFields, type LaneChoice, type TrackFix } from '~~/shared/track/fix'
import { MAX_LANE } from '~~/shared/track/geometry'

/**
 * Track correction, persisted. Each outdoor run is analysed once (the verdict,
 * track or not, is stored in `intervals_icu_workouts.track_fix`), and a
 * correction is written onto the normalized payload with `applyTrackFix`.
 * Sync re-applies the stored fix after normalizing (see sync.ts), so it
 * survives re-syncs and renormalize.
 */

const W = schema.intervalsIcuWorkouts
/** Runs analysed per call: one stream fetch each. */
const PER_RUN_LIMIT = 8
/** How far back the post-sync pass looks for runs not analysed yet. */
const LOOKBACK_DAYS = 120

type Fields = Record<string, unknown>

function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/** intervals streams (array of {type, data, data2}) → {time, lat, lng, distance}. */
function fromIntervals(raw: unknown): { time: number[]; lat: (number | null)[]; lng: (number | null)[]; distance: (number | null)[] | null } | null {
  if (!Array.isArray(raw)) return null
  const by = new Map<string, { data?: unknown[]; data2?: unknown[] }>()
  for (const s of raw as Array<{ type?: string; data?: unknown[]; data2?: unknown[] }>) if (s?.type) by.set(s.type, s)
  const time = by.get('time')?.data
  const ll = by.get('latlng')
  if (!Array.isArray(time) || !Array.isArray(ll?.data) || !Array.isArray(ll?.data2) || ll.data.length !== time.length) return null
  const dist = by.get('distance')?.data
  return {
    time: time.map((t) => num(t) ?? 0),
    lat: ll.data.map(num),
    lng: ll.data2.map(num),
    distance: Array.isArray(dist) && dist.length === time.length ? dist.map(num) : null,
  }
}

function fromGarmin(f: Fields | null): ReturnType<typeof fromIntervals> {
  if (!f || !Array.isArray(f.time) || !Array.isArray(f.latlng)) return null
  const ll = f.latlng as Array<[unknown, unknown] | null>
  return {
    time: (f.time as unknown[]).map((t) => num(t) ?? 0),
    lat: ll.map((p) => num(p?.[0])),
    lng: ll.map((p) => num(p?.[1])),
    distance: Array.isArray(f.distance) ? (f.distance as unknown[]).map(num) : null,
  }
}

async function loadCreds(userId: string) {
  const c = await useDb().query.intervalsIcuConfig.findFirst({ where: eq(schema.intervalsIcuConfig.userId, userId) })
  if (!c?.athleteId || !c.apiKeyEncrypted) return null
  try {
    return { athleteId: c.athleteId, apiKey: decryptSecret(c.apiKeyEncrypted) }
  } catch {
    return null
  }
}

/** The athlete's usual track lane (last lane they picked), 1 by default. */
export async function loadUsualLane(userId: string): Promise<number> {
  const p = await useDb().query.athleteProfiles.findFirst({ where: eq(schema.athleteProfiles.userId, userId) })
  const l = num((p?.payload as Fields | undefined)?.trackLane)
  return l && l >= 1 && l <= MAX_LANE ? Math.round(l) : 1
}

async function saveUsualLane(userId: string, lane: number) {
  const db = useDb()
  const P = schema.athleteProfiles
  const row = await db.query.athleteProfiles.findFirst({ where: eq(P.userId, userId) })
  if (!row) return
  await db
    .update(P)
    .set({ payload: { ...row.payload, trackLane: lane } })
    .where(eq(P.userId, userId))
}

/** Is this row a candidate at all (outdoor run with some distance)? Cheap, no I/O. */
export function isTrackCandidate(sport: string | null, payload: Fields, rawType: string | null): boolean {
  if (sport !== 'run') return false
  if (payload.isTrainer === true) return false
  if (rawType && /virtual|treadmill/i.test(rawType)) return false
  if (typeof payload.title === 'string' && /treadmill|indoor/i.test(payload.title)) return false
  return (num(payload.distanceM) ?? 0) >= 1200
}

async function fetchInput(userId: string, externalId: string, source: string | null) {
  if (source === 'garmin' || externalId.startsWith(GARMIN_EXTERNAL_PREFIX)) {
    return fromGarmin(await loadGarminStreamFields(userId, externalId, ['time', 'latlng', 'distance']))
  }
  const creds = await loadCreds(userId)
  if (!creds) return null
  return fromIntervals(await getActivityStreams(creds, externalId))
}

/** Write a fix and the payload it implies. */
async function store(userId: string, externalId: string, payload: Fields, fix: TrackFix) {
  const next = applyTrackFix(payload as unknown as DistanceFields, fix) as unknown as Fields
  await useDb()
    .update(W)
    .set({ trackFix: fix as unknown as Fields, payload: next })
    .where(and(eq(W.userId, userId), eq(W.externalId, externalId)))
}

/**
 * Analyse one run now (fetching its GPS) and store the verdict. `lane`
 * overrides the athlete's usual lane for this run. Returns null when the row
 * isn't a candidate or its streams can't be read (nothing stored, retried later).
 */
export async function analyseRun(userId: string, externalId: string, lane: LaneChoice = null): Promise<TrackFix | null> {
  const [row] = await useDb()
    .select({ payload: W.payload, sport: W.sportType, raw: W.raw, source: W.source })
    .from(W)
    .where(and(userLiveWorkouts(userId), eq(W.externalId, externalId)))
    .limit(1)
  if (!row) return null
  const payload = row.payload as Fields
  const rawType = typeof (row.raw as Fields | null)?.type === 'string' ? ((row.raw as Fields).type as string) : null
  if (!isTrackCandidate(row.sport, payload, rawType)) return null
  const input = await fetchInput(userId, externalId, row.source)
  const fix = input ? buildTrackFix(input, { lane, defaultLane: await loadUsualLane(userId) }) : buildTrackFix({ time: [], lat: [], lng: [], distance: null })
  await store(userId, externalId, payload, fix)
  return fix
}

/**
 * Change the lane of an analysed track run (no GPS fetch: the stored series
 * covers every lane). A number is remembered as the athlete's usual lane.
 */
export async function setRunLane(userId: string, externalId: string, choice: LaneChoice): Promise<TrackFix | null> {
  const [row] = await useDb()
    .select({ payload: W.payload, trackFix: W.trackFix })
    .from(W)
    .where(and(userLiveWorkouts(userId), eq(W.externalId, externalId)))
    .limit(1)
  const fix = row?.trackFix as unknown as TrackFix | null
  if (!row || !fix?.series) return null
  const next = withLane(fix, choice, await loadUsualLane(userId))
  await store(userId, externalId, row.payload as Fields, next)
  if (typeof choice === 'number') await saveUsualLane(userId, next.lane)
  return next
}

/**
 * Post-sync pass: analyse up to 8 recent outdoor runs with no current verdict,
 * newest first. Failures stop the pass (rate limits); the rest wait for the
 * next sync.
 */
export async function analyseNewRuns(userId: string, limit = PER_RUN_LIMIT): Promise<{ analysed: number; corrected: number }> {
  const since = new Date(Date.now() - LOOKBACK_DAYS * 864e5).toISOString().slice(0, 10)
  const rows = await useDb()
    .select({ externalId: W.externalId, payload: W.payload, sport: W.sportType, raw: W.raw })
    .from(W)
    .where(
      and(
        userLiveWorkouts(userId),
        eq(W.sportType, 'run'),
        gte(W.workoutDate, since),
        or(isNull(W.trackFix), sql`coalesce((${W.trackFix}->>'version')::int, 0) < ${TRACK_FIX_VERSION}`),
      ),
    )
    .orderBy(desc(W.workoutDate))
  let analysed = 0
  let corrected = 0
  for (const r of rows) {
    if (analysed >= limit) break
    const rawType = typeof (r.raw as Fields | null)?.type === 'string' ? ((r.raw as Fields).type as string) : null
    if (!isTrackCandidate(r.sport, r.payload as Fields, rawType)) continue
    try {
      const fix = await analyseRun(userId, r.externalId)
      analysed++
      if (fix?.status === 'corrected') corrected++
    } catch (err) {
      console.warn('[track] analysis stopped:', err instanceof Error ? err.message : err)
      break
    }
  }
  return { analysed, corrected }
}

/** Stored fixes for some rows (for the sync to re-apply after normalizing). */
export async function loadTrackFixes(userId: string, externalIds: string[]): Promise<Map<string, TrackFix>> {
  const out = new Map<string, TrackFix>()
  if (!externalIds.length) return out
  for (let i = 0; i < externalIds.length; i += 500) {
    const rows = await useDb()
      .select({ externalId: W.externalId, trackFix: W.trackFix })
      .from(W)
      .where(and(eq(W.userId, userId), inArray(W.externalId, externalIds.slice(i, i + 500))))
    for (const r of rows) if (r.trackFix) out.set(r.externalId, r.trackFix as unknown as TrackFix)
  }
  return out
}
