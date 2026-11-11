/**
 * Activity pairing backfill / calibration (docs/plans/activity-pairing.md).
 *
 *   npx tsx server/scripts/pair-activities.ts --user ID [--friend ID]
 *     [--days 90 | --from YYYY-MM-DD --to YYYY-MM-DD] [--recompute] [--dry-run]
 *
 * Prints one line per evaluated candidate, then the report counts.
 * Needs DATABASE_URL (run with `--env-file=.env`).
 */
import { parseArgs } from 'node:util'
import { loadAthleteToday } from '../utils/athlete-tz'
import { addDaysIso } from '../utils/date-tz'
import { pairActivitiesFor } from '../services/pairing/run'

const { values } = parseArgs({
  options: {
    user: { type: 'string' },
    friend: { type: 'string' },
    days: { type: 'string' },
    from: { type: 'string' },
    to: { type: 'string' },
    recompute: { type: 'boolean', default: false },
    'dry-run': { type: 'boolean', default: false },
  },
})
if (!values.user) {
  console.error('Usage: pair-activities.ts --user ID [--friend ID] [--days N | --from D --to D] [--recompute] [--dry-run]')
  process.exit(1)
}

const today = await loadAthleteToday(values.user)
const toDate = values.to ?? today
const fromDate = values.from ?? addDaysIso(toDate, -Number(values.days ?? 90))

const report = await pairActivitiesFor(values.user, {
  fromDate,
  toDate,
  friendIds: values.friend ? [values.friend] : undefined,
  recompute: values.recompute,
  dryRun: values['dry-run'],
})

const pad = (s: string | number, n: number) => String(s).slice(0, n).padEnd(n)
for (const l of report.lines) {
  const d = l.decision
  console.log(
    [
      l.date,
      pad(l.sport, 8),
      pad(l.titleMine, 24),
      pad(l.titleTheirs, 24),
      pad(d.status, 9),
      pad(d.method, 4),
      `${pad(d.togetherSec, 5)}s`,
      `share ${d.stats.togetherShare ?? '-'}`,
      `median ${d.stats.medianSepM ?? '-'}m`,
      `gap ${d.stats.startGapSec}s`,
    ].join('  '),
  )
}
const counts = { ...report, lines: undefined }
console.log(`\n${values['dry-run'] ? 'DRY RUN ' : ''}${fromDate}..${toDate}`, JSON.stringify(counts))
process.exit(0)
