/**
 * Replay the intervals.icu normalizer over stored data.
 *
 *   npx tsx server/scripts/renormalize.ts [--user <id>] [--dry-run]
 *     Re-derives `payload` (+ `sport_type`) from the stored `raw` JSON for
 *     every workout/wellness row that has one. Local only, no API calls.
 *
 *   npx tsx server/scripts/renormalize.ts --refetch-days <N> [--user <id>]
 *     For rows synced before raw capture existed: re-pulls the last N days
 *     from intervals.icu (read-only GETs, stored creds) for each connected
 *     user via the normal sync path, which upserts payload + raw and applies
 *     upstream tombstones. Users with a sync already running are skipped.
 *
 *   npx tsx server/scripts/renormalize.ts --fit-backfill [--user <id>]
 *     Downloads the original FIT file for every outdoor distance activity
 *     without a `fit_summary` (one at a time, read-only), stores the watch's
 *     ascent/descent + timer/elapsed, and re-normalizes those rows.
 *
 * Run migrations first (needs the `raw`, `deleted_at`, `timezone`, `fit_summary` columns).
 */
import 'dotenv/config'
import { and, eq, isNotNull, isNull } from 'drizzle-orm'
import { useDb, schema } from '../db/client'
import { normalizeActivity, normalizeWellness } from '../services/sync/normalize'
import { applyTrackFix, type TrackFix } from '../../shared/track/fix'
import type { RawActivity, RawWellness } from '../services/sync/intervalsIcu'
import { runSync, SyncInProgressError, wantsFitSummary } from '../services/sync/sync'
import { fetchFitSummary, isCurrentFitSummary, type FitSummary } from '../services/sync/fitSummary'
import { decryptSecret } from '../utils/crypto'

type Args = { user?: string; dryRun: boolean; refetchDays?: number; fitBackfill?: boolean }

function parseArgs(argv: string[]): Args {
  const args: Args = { dryRun: false }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--dry-run') args.dryRun = true
    else if (a === '--user') args.user = argv[++i]
    else if (a === '--fit-backfill') args.fitBackfill = true
    else if (a === '--refetch-days') {
      const n = Number(argv[++i])
      if (!Number.isInteger(n) || n < 1 || n > 1100) {
        throw new Error('--refetch-days must be an integer between 1 and 1100')
      }
      args.refetchDays = n
    } else throw new Error(`Unknown argument: ${a}`)
  }
  return args
}

async function replayFromRaw(args: Args) {
  const db = useDb()
  const W = schema.intervalsIcuWorkouts
  const H = schema.intervalsIcuWellness

  const workouts = await db.query.intervalsIcuWorkouts.findMany({
    where: and(isNotNull(W.raw), args.user ? eq(W.userId, args.user) : undefined),
  })
  let workoutsChanged = 0
  const sportChanges = new Map<string, number>()
  for (const row of workouts) {
    // Keep the original syncedAt so the payload reflects when data was pulled.
    const activity = applyTrackFix(
      normalizeActivity(row.raw as RawActivity, row.syncedAt.toISOString(), row.fitSummary as unknown as FitSummary | null),
      row.trackFix as unknown as TrackFix | null,
    )
    const payload = activity as unknown as Record<string, unknown>
    if (JSON.stringify(payload) === JSON.stringify(row.payload) && row.sportType === activity.sport) continue
    workoutsChanged++
    if (row.sportType !== activity.sport) {
      const key = `${activity.rawSport}: ${row.sportType} → ${activity.sport}`
      sportChanges.set(key, (sportChanges.get(key) ?? 0) + 1)
    }
    if (!args.dryRun) {
      await db
        .update(W)
        .set({ payload, sportType: activity.sport, workoutDate: activity.date || null })
        .where(eq(W.id, row.id))
    }
  }

  const wellness = await db.query.intervalsIcuWellness.findMany({
    where: and(isNotNull(H.raw), args.user ? eq(H.userId, args.user) : undefined),
  })
  let wellnessChanged = 0
  for (const row of wellness) {
    const entry = normalizeWellness(row.raw as RawWellness, row.syncedAt.toISOString())
    if (!entry) continue
    const payload = entry as unknown as Record<string, unknown>
    if (JSON.stringify(payload) === JSON.stringify(row.payload)) continue
    wellnessChanged++
    if (!args.dryRun) {
      await db.update(H).set({ payload }).where(eq(H.id, row.id))
    }
  }

  const verb = args.dryRun ? 'would update' : 'updated'
  console.log(`workouts with raw: ${workouts.length}, ${verb}: ${workoutsChanged}`)
  for (const [k, n] of sportChanges) console.log(`  ${k} (${n})`)
  console.log(`wellness with raw: ${wellness.length}, ${verb}: ${wellnessChanged}`)
}

async function refetch(args: Args, days: number) {
  if (args.dryRun) throw new Error('--dry-run is not supported with --refetch-days')
  const db = useDb()
  const targets = await db.query.intervalsIcuConfig.findMany({
    where: and(
      eq(schema.intervalsIcuConfig.connected, true),
      args.user ? eq(schema.intervalsIcuConfig.userId, args.user) : undefined,
    ),
  })
  for (const t of targets) {
    try {
      const r = await runSync(t.userId, { windowDays: days })
      console.log(
        `user=${t.userId} ${r.oldest}..${r.newest}: ${r.activitiesSynced} activities, ` +
          `${r.wellnessSynced} wellness, ${r.activitiesTombstoned} tombstoned upstream`,
      )
    } catch (err) {
      if (err instanceof SyncInProgressError) console.warn(`user=${t.userId} skipped: sync already running`)
      else console.error(`user=${t.userId} failed:`, err)
    }
  }
}

async function fitBackfill(args: Args) {
  const db = useDb()
  const W = schema.intervalsIcuWorkouts
  const configs = await db.query.intervalsIcuConfig.findMany({
    where: and(
      eq(schema.intervalsIcuConfig.connected, true),
      args.user ? eq(schema.intervalsIcuConfig.userId, args.user) : undefined,
    ),
  })
  for (const cfg of configs) {
    if (!cfg.athleteId || !cfg.apiKeyEncrypted) continue
    const creds = { athleteId: cfg.athleteId, apiKey: decryptSecret(cfg.apiKeyEncrypted) }
    const rows = await db.query.intervalsIcuWorkouts.findMany({
      where: and(eq(W.userId, cfg.userId), isNotNull(W.raw), isNull(W.deletedAt)),
    })
    const todo = rows
      .filter((r) => wantsFitSummary(r.raw as RawActivity))
      .filter((r) => !isCurrentFitSummary(r.fitSummary as unknown as FitSummary | null))
      .sort((a, b) => (b.workoutDate ?? '').localeCompare(a.workoutDate ?? ''))
    let ok = 0
    for (const [i, row] of todo.entries()) {
      let fit: FitSummary
      try {
        fit = await fetchFitSummary(creds, row.externalId)
      } catch (err) {
        console.warn(`user=${cfg.userId} stopped at ${i}/${todo.length}:`, err instanceof Error ? err.message : err)
        break
      }
      if (fit.status === 'ok') ok++
      const activity = applyTrackFix(normalizeActivity(row.raw as RawActivity, row.syncedAt.toISOString(), fit), row.trackFix as unknown as TrackFix | null)
      if (!args.dryRun) {
        await db
          .update(W)
          .set({ fitSummary: fit as unknown as Record<string, unknown>, payload: activity as unknown as Record<string, unknown> })
          .where(eq(W.id, row.id))
      }
      await new Promise((r) => setTimeout(r, 150))
    }
    console.log(`user=${cfg.userId}: ${todo.length} candidates, ${ok} with device summary`)
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.fitBackfill) await fitBackfill(args)
  else if (args.refetchDays) await refetch(args, args.refetchDays)
  else await replayFromRaw(args)
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
