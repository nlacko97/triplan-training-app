/**
 * Garmin Connect (Personal API) sync from the command line.
 *
 *   npx tsx server/scripts/garmin-sync.ts --user <id> --connect-env
 *     Stores GARMIN_API_KEY from .env (encrypted) as this user's Garmin key.
 *
 *   npx tsx server/scripts/garmin-sync.ts --user <id> [--from YYYY-MM-DD] [--max-fit N] [--recompute]
 *     Syncs daily wellness + activities (+ FIT files, training load). --from
 *     backfills history; --max-fit raises the per-run FIT download cap;
 *     --recompute recomputes load for every activity in the window.
 *
 *   npx tsx server/scripts/garmin-sync.ts --user <id> --seed-thresholds
 *     Rebuilds athlete_threshold_history from intervals.icu's per-activity
 *     threshold snapshots, then recomputes all Garmin activity loads.
 *
 *   npx tsx server/scripts/garmin-sync.ts --user <id> --project
 *     Only re-projects stored Garmin rows into intervals_icu_workouts /
 *     _wellness (Garmin-only users; no Garmin API call).
 *
 *   npx tsx server/scripts/garmin-sync.ts --user <id> --recompute-local
 *     Recomputes load + best efforts for every stored activity from the stored
 *     FIT files, re-marks duplicates and re-projects (no Garmin API call).
 */
import 'dotenv/config'
import { connectGarminPersonal, recomputeGarminActivities, syncGarminUser } from '../services/garmin/sync'
import { seedThresholdsFromIntervals } from '../services/load/thresholds'
import { projectGarmin } from '../services/garmin/project'

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const has = (name: string) => process.argv.includes(name)

async function main() {
  const user = arg('--user')
  if (!user) throw new Error('--user <id> is required')
  const log = (m: string) => console.log(`[garmin] ${m}`)

  if (has('--project')) {
    const t0 = Date.now()
    log(`projection: ${JSON.stringify(await projectGarmin(user))} in ${Math.round((Date.now() - t0) / 1000)} s`)
    process.exit(0)
  }
  if (has('--recompute-local')) {
    const t0 = Date.now()
    const res = await recomputeGarminActivities(user, log)
    log(`recomputed in ${Math.round((Date.now() - t0) / 1000)} s: ${JSON.stringify(res)}`)
    process.exit(0)
  }
  if (has('--connect-env')) {
    const key = process.env.GARMIN_API_KEY
    if (!key) throw new Error('GARMIN_API_KEY is not set')
    const { timezone } = await connectGarminPersonal(user, key)
    log(`connected (timezone ${timezone ?? 'unknown'})`)
  }
  if (has('--seed-thresholds')) {
    const n = await seedThresholdsFromIntervals(user)
    log(`threshold history: ${n} change points from intervals.icu`)
  }
  const doSync = arg('--from') || has('--recompute') || has('--seed-thresholds') || !has('--connect-env')
  if (doSync) {
    const t0 = Date.now()
    const res = await syncGarminUser(user, {
      fromDate: arg('--from'),
      maxFitDownloads: arg('--max-fit') ? Number(arg('--max-fit')) : undefined,
      recomputeAll: has('--recompute') || has('--seed-thresholds'),
      log,
    })
    log(`done in ${Math.round((Date.now() - t0) / 1000)} s: ${JSON.stringify(res)}`)
  }
  process.exit(0)
}

main().catch((err) => {
  console.error(err)
  process.exit(1)
})
