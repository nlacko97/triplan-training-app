/**
 * Backfill activity ↔ planned-workout links.
 *
 *   npx tsx server/scripts/link-activities.ts [--user <id>] [--since YYYY-MM-DD]
 *
 * Uses intervals.icu's `paired_event_id` on each activity (read-only event
 * GETs), then falls back to same day + sport + duration against pushed
 * workouts. Never writes to intervals.icu. Safe to re-run: existing and
 * user-removed links are left alone.
 */
import 'dotenv/config'
import { useDb, schema } from '../db/client'
import { autoLinkActivities } from '../services/workouts/activityLink'
import { decryptSecret } from '../utils/crypto'

async function main() {
  const argv = process.argv.slice(2)
  let user: string | undefined
  let since = '2025-01-01'
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--user') user = argv[++i]
    else if (argv[i] === '--since') since = argv[++i]!
    else throw new Error(`Unknown argument: ${argv[i]}`)
  }
  const configs = await useDb().select().from(schema.intervalsIcuConfig)
  for (const c of configs) {
    if (user && c.userId !== user) continue
    if (!c.athleteId || !c.apiKeyEncrypted || !c.connected) continue
    const res = await autoLinkActivities(
      c.userId,
      { athleteId: c.athleteId, apiKey: decryptSecret(c.apiKeyEncrypted) },
      { since },
    )
    console.log(c.userId, res)
  }
  process.exit(0)
}
main().catch((e) => {
  console.error(e)
  process.exit(1)
})
