/**
 * Web push from the command line: check which devices an athlete turned on
 * and send them something.
 *
 *   npx tsx server/scripts/push-test.ts --user <id> [--list | --brief | --title "…" --body "…" --href /plan]
 *
 * (default)  send a test notification to every subscribed device
 * --list     list the athlete's subscribed devices; nothing is sent
 * --brief    send today's morning brief now (email + push, like "Send me one now")
 * --title / --body / --href   a custom test notification (href opens on tap)
 *
 * Needs VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY in .env. A phone subscribes from
 * Settings → Notifications → Phone notifications (on iPhone: Home Screen app only).
 */
import 'dotenv/config'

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
  const push = await import('../services/notifications/push')
  if (!push.pushEnabled()) throw new Error('VAPID keys missing: set VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY in .env')

  const devices = await push.listSubscriptions(userId)
  console.log(`${devices.length} device${devices.length === 1 ? '' : 's'}:`)
  for (const d of devices) console.log(`  #${d.id} ${d.deviceLabel ?? 'device'} · since ${d.createdAt.toISOString().slice(0, 10)} · last push ${d.lastSentAt?.toISOString() ?? 'never'}`)
  if (flag('--list')) return
  if (!devices.length) throw new Error('No subscribed devices. Turn on Phone notifications in Settings first.')

  if (flag('--brief')) {
    const { runMorningBriefForUser } = await import('../services/morningBrief/run')
    const r = await runMorningBriefForUser(userId, { force: true })
    console.log(`morning brief: ${r.status}${r.brief ? ` · “${r.brief.subject}”` : ''}`)
    return
  }
  const r = await push.sendPush(userId, {
    title: arg('--title') ?? 'TriPlan test',
    body: arg('--body') ?? 'If you can read this on your phone, push works.',
    href: arg('--href') ?? '/',
    tag: 'test',
  })
  console.log(`delivered to ${r.delivered}/${r.devices}${r.removed ? ` · removed ${r.removed} expired` : ''}`)
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error(e instanceof Error ? e.message : e)
    process.exit(1)
  })
