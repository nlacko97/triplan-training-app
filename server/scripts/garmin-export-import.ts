/**
 * Import an unzipped Garmin "Export Your Data" folder without the browser
 * (same server path the Settings card uses). Handy for testing and for
 * importing an export on someone's behalf.
 *
 *   npx tsx server/scripts/garmin-export-import.ts --user <id> --dir <path to DI_CONNECT> [--no-process | --wellness-only | --thresholds-only]
 *
 * --wellness-only re-reads just the daily summaries, sleep and HRV and re-projects
 * (repairs imports made before sleep/HRV were merged per day). --thresholds-only
 * stops after writing Garmin's dated threshold history (then run
 * `garmin-sync.ts --recompute-local`).
 */
import 'dotenv/config'
import fs from 'node:fs'
import path from 'node:path'
import { projectGarmin } from '../services/garmin/project'
import { groupWellness, importActivities, importFitFiles, importHrZones, importThresholdHistory, importWellness, pendingFitStarts, processGarminImport, startGarminImportJob } from '../services/garmin/exportImport'
import { EXPORT_PATHS, exportBiometricsToThresholds, fitFileHeader, FIT_MATCH_TOLERANCE_MS } from '~~/shared/garminExport'
import { unzipEntries } from '../utils/unzip'

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}

function walk(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]))
}

async function main() {
  const user = arg('--user')
  const dir = arg('--dir')
  if (!user || !dir) throw new Error('--user <id> and --dir <DI_CONNECT folder> are required')
  const files = walk(dir).map((f) => f.split(path.sep).join('/'))
  const pick = (re: RegExp) => files.filter((f) => re.test(f))
  const json = (f: string) => JSON.parse(fs.readFileSync(f, 'utf8'))

  const wellnessOnly = process.argv.includes('--wellness-only')
  const skipActivities = wellnessOnly || process.argv.includes('--thresholds-only')
  const activities = skipActivities ? [] : pick(EXPORT_PATHS.summaries).flatMap((f) => (json(f) as Array<{ summarizedActivitiesExport?: Record<string, unknown>[] }>).flatMap((p) => p.summarizedActivitiesExport ?? []))
  if (!skipActivities) {
    const a = await importActivities(user, activities)
    console.log(`activities: ${a.inserted} new, ${a.skipped} skipped (of ${activities.length})`)
  }

  const uds = pick(EXPORT_PATHS.uds).flatMap((f) => json(f) as Record<string, unknown>[])
  const sleep = pick(EXPORT_PATHS.sleep).flatMap((f) => json(f) as Record<string, unknown>[])
  const health = pick(EXPORT_PATHS.health).flatMap((f) => json(f) as Record<string, unknown>[])
  console.log(`wellness days written: ${await importWellness(user, groupWellness(uds, sleep, health))}`)
  if (wellnessOnly) {
    console.log('projection:', await projectGarmin(user))
    process.exit(0)
  }

  for (const f of pick(EXPORT_PATHS.hrZones)) console.log(`HR zones stored: ${await importHrZones(user, json(f))}`)
  const bio = pick(EXPORT_PATHS.bioMetrics).flatMap((f) => json(f) as Record<string, unknown>[])
  if (bio.length) console.log(`threshold history rows: ${await importThresholdHistory(user, exportBiometricsToThresholds(bio))}`)
  if (process.argv.includes('--thresholds-only')) process.exit(0)

  const wanted = (await pendingFitStarts(user)).map((p) => p.startMs)
  let matched = 0
  const unmatched: string[] = []
  for (const z of pick(EXPORT_PATHS.uploadedZip)) {
    const batch: Array<{ name: string; data: Buffer }> = []
    for (const e of unzipEntries(fs.readFileSync(z))) {
      if (!/\.fit$/i.test(e.name) || e.data.length < 200) continue
      const h = fitFileHeader(e.data)
      if (!h || h.type !== 4 || h.timeCreatedMs === null || !wanted.some((w) => Math.abs(w - h.timeCreatedMs!) <= FIT_MATCH_TOLERANCE_MS)) continue
      batch.push({ name: e.name, data: e.data })
    }
    for (let i = 0; i < batch.length; i += 25) {
      const r = await importFitFiles(user, batch.slice(i, i + 25))
      matched += r.matched
      unmatched.push(...r.unmatched)
    }
  }
  console.log(`FIT files attached: ${matched}, unmatched: ${unmatched.length}`)

  if (process.argv.includes('--no-process')) process.exit(0)
  const job = await startGarminImportJob(user)
  const t0 = Date.now()
  await processGarminImport(user, job.id)
  console.log(`processed in ${Math.round((Date.now() - t0) / 1000)} s`)
  process.exit(0)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
