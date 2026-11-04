/**
 * Sunday re-plan from the command line (same service as the scheduled task).
 *
 *   npx tsx server/scripts/sunday-replan.ts --user <id> [--dry-run] [--force-time] [--no-email] [--next-week N --review-week M]
 *
 * --dry-run     print the context the fill model would read and the "why" lines; no model call, no writes
 * --force-time  ignore the Sunday 18:00–23:59 (athlete-local) window; on a weekday it acts as if
 *               the coming Sunday were tonight
 * --no-email    draft but do not send the email
 * --next-week N [--review-week M]  testing: draft week N from the review of week M (default N-1)
 *               instead of the week after tonight; use it when the real week already has a draft waiting
 *
 * A real run costs a few cents (one or two OpenAI calls) and leaves a draft on the Plan page.
 */
import 'dotenv/config'

// Services throw h3's createError, a Nitro auto-import that tsx doesn't have.
;(globalThis as Record<string, unknown>).createError = (o: { statusCode?: number; statusMessage?: string }) =>
  Object.assign(new Error(o.statusMessage ?? 'error'), o)

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name)
  return i >= 0 ? process.argv[i + 1] : undefined
}
const flag = (name: string) => process.argv.includes(name)

async function main() {
  const userId = arg('--user')
  if (!userId) throw new Error('--user is required')
  const { runSundayReplanForUser } = await import('../services/plan/sundayReplan')
  const t0 = Date.now()
  const r = await runSundayReplanForUser(userId, {
    dryRun: flag('--dry-run'),
    forceTime: flag('--force-time'),
    noEmail: flag('--no-email'),
    nextWeek: arg('--next-week') ? Number(arg('--next-week')) : undefined,
    reviewWeek: arg('--review-week') ? Number(arg('--review-week')) : undefined,
  })
  console.log(`status: ${r.status}${r.planId ? ` · plan ${r.planId}` : ''}${r.reviewWeek ? ` · review week ${r.reviewWeek} → draft week ${r.nextWeek}` : ''} (${((Date.now() - t0) / 1000).toFixed(1)} s)`)
  if (r.draftId) console.log(`draft: ${r.draftId}`)
  if (r.email) console.log(`email: ${r.email}`)
  if (r.context) {
    console.log('\ncontext (what the fill model reads):')
    console.log(r.context.context)
    console.log('\nwhy (email + banner):')
    for (const w of r.context.why) console.log(`  - ${w}`)
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
