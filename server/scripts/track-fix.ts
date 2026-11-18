/**
 * Track correction backfill / inspection (services/track/analyse.ts).
 *
 *   npx tsx server/scripts/track-fix.ts --user ID                 # analyse runs not analysed yet (last 120 days)
 *   npx tsx server/scripts/track-fix.ts --user ID --limit 50
 *   npx tsx server/scripts/track-fix.ts --user ID --id i209823467 [--lane 1..8 | --lane watch]
 *   npx tsx server/scripts/track-fix.ts --user ID --list          # stored track sessions
 *   npx tsx server/scripts/track-fix.ts --user ID --reapply       # re-put stored fixes on the payloads (no GPS fetch)
 *
 * --id re-analyses one run (fetches its GPS again). --lane sets that run's
 * lane without touching the athlete's usual lane.
 */
import 'dotenv/config'
import { and, eq, sql } from 'drizzle-orm'
import { useDb, schema } from '../db/client'
import { analyseNewRuns, analyseRun } from '../services/track/analyse'
import { applyTrackFix, type DistanceFields, type LaneChoice, type TrackFix } from '../../shared/track/fix'

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`)
  return i >= 0 ? process.argv[i + 1] : undefined
}

const userId = arg('user')
if (!userId) {
  console.error('--user is required')
  process.exit(1)
}

const km = (m: number | null | undefined) => (m == null ? '–' : `${(m / 1000).toFixed(2)} km`)
function line(id: string, date: string | null, title: string, fix: TrackFix | null) {
  if (!fix) return console.log(`${date} ${id} ${title}: not a candidate`)
  const extra = fix.series ? ` laps ${fix.lapsOnTrack}, lane ${fix.lane} (${fix.laneSource}), watch ${km(fix.rawTotalM)} → ${km(fix.correctedTotalM)}, gps p50 ${fix.fit?.residualP50M} m` : ''
  console.log(`${date} ${id} ${title}: ${fix.status}${extra}`)
}

const W = schema.intervalsIcuWorkouts
if (process.argv.includes('--list')) {
  const rows = await useDb()
    .select({ id: W.externalId, date: W.workoutDate, payload: W.payload, fix: W.trackFix })
    .from(W)
    .where(and(eq(W.userId, userId), sql`${W.trackFix}->>'status' in ('corrected', 'within', 'device')`))
  for (const r of rows.sort((a, b) => (a.date ?? '').localeCompare(b.date ?? ''))) {
    line(r.id, r.date, String((r.payload as Record<string, unknown>).title ?? ''), r.fix as unknown as TrackFix)
  }
} else if (process.argv.includes('--reapply')) {
  // E.g. after a sync by a server still on code without track corrections.
  const rows = await useDb()
    .select({ id: W.externalId, payload: W.payload, fix: W.trackFix })
    .from(W)
    .where(and(eq(W.userId, userId), sql`${W.trackFix} is not null`))
  let changed = 0
  for (const r of rows) {
    const next = applyTrackFix(r.payload as unknown as DistanceFields, r.fix as unknown as TrackFix) as unknown as Record<string, unknown>
    if (JSON.stringify(next) === JSON.stringify(r.payload)) continue
    await useDb().update(W).set({ payload: next }).where(and(eq(W.userId, userId), eq(W.externalId, r.id)))
    changed++
  }
  console.log({ checked: rows.length, changed })
} else if (arg('id')) {
  const laneArg = arg('lane')
  const lane: LaneChoice = laneArg === 'watch' ? 'watch' : laneArg ? Number(laneArg) : null
  const fix = await analyseRun(userId, arg('id')!, lane)
  line(arg('id')!, null, '', fix)
} else {
  const res = await analyseNewRuns(userId, Number(arg('limit') ?? 200))
  console.log(res)
}
process.exit(0)
