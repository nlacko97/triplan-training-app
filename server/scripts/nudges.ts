/**
 * Phone nudges (notifications v2) from the command line: same service as the
 * 15-minute `notify:nudges` task.
 *
 *   npx tsx server/scripts/nudges.ts --user <id> [--send] [--at ISO] [--only feel_prompt|threshold_change|watch_check|readiness_drop]
 *
 * (default)  list what would be pushed right now (ignores quiet hours); nothing is sent
 * --send     send them (quiet hours, the daily cap and dedupe apply, like the task)
 * --at ISO   pretend it is this instant, e.g. 2026-11-09T18:30:00Z for the evening watch check
 */
import 'dotenv/config'

;(globalThis as Record<string, unknown>).createError = (o: { statusCode?: number; statusMessage?: string }) =>
  Object.assign(new Error(o.statusMessage ?? 'error'), o)

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}

async function main() {
  const userId = arg('--user')
  if (!userId) throw new Error('--user is required')
  const { runNudgesForUser } = await import('../services/notifications/nudges')
  const at = arg('--at')
  const only = arg('--only') as import('../services/notifications/send').NotificationKind | undefined
  const out = await runNudgesForUser(userId, { now: at ? new Date(at) : undefined, dryRun: !process.argv.includes('--send'), only })
  if (!out.length) console.log('nothing to push right now')
  for (const o of out) console.log(`[${o.result}] ${o.kind} ${o.dedupeKey}\n  ${o.text.title}\n  ${o.text.body}\n  → ${o.href}`)
}

main().then(
  () => process.exit(0),
  (err) => {
    console.error(err)
    process.exit(1)
  },
)
