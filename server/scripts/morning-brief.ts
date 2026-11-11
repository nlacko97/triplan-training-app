/**
 * Morning brief from the command line (same service as the scheduled task).
 *
 *   npx tsx server/scripts/morning-brief.ts --user <id> [--send] [--scheduled] [--html out.html]
 *
 * (default)    build today's brief and print the plain-text version; nothing is sent
 * --send       send it now (ignores the time window and today's dedupe; the real one still goes)
 * --scheduled  run exactly what the 15-minute task does for this user right now (window, sleep, dedupe)
 * --html F     also write the HTML body to F, to open in a browser
 * --at ISO     pretend it is this instant (e.g. 2026-11-09T05:30:00Z) for the window and weather
 *
 * With SMTP_URL=smtp://localhost:1025 in .env (the dev default) a sent brief lands in
 * Mailpit at http://localhost:8025, not in a real inbox.
 */
import 'dotenv/config'
import { writeFileSync } from 'node:fs'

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
  const { runMorningBriefForUser } = await import('../services/morningBrief/run')
  const { mailTransport } = await import('../utils/mailer')
  const scheduled = flag('--scheduled')
  const send = flag('--send') || scheduled
  const at = arg('--at')
  const r = await runMorningBriefForUser(userId, { force: !scheduled, dryRun: !send, now: at ? new Date(at) : undefined })
  console.log(`status: ${send ? r.status : 'preview'}${r.reason ? ` (${r.reason})` : ''}${send ? ` · transport: ${mailTransport()}` : ''}`)
  if (!r.brief) return
  console.log(`subject: ${r.brief.subject}`)
  console.log(`watch:   [${r.brief.watch.kind}] ${r.brief.watch.text}\n`)
  console.log(r.brief.text)
  const out = arg('--html')
  if (out) {
    writeFileSync(out, r.brief.html)
    console.log(`\nhtml → ${out}`)
  }
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
