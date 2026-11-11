import { and, inArray, or, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { mapLimited } from '../../utils/map-limited'
import { addDaysIso } from '../../utils/date-tz'
import { pairingFriendIds } from '../friends/friendships'
import {
  decidePair,
  isTimeCandidate,
  orderPair,
  PAIRING_VERSION,
  type PairCandidateSide,
  type PairDecision,
} from '~~/shared/pairing'
import { loadPairingRows, type PairingRow } from './start'
import { createTrackLoader } from './tracks'

/**
 * Detect "trained together" pairs for one athlete against their friends.
 * Plan: docs/plans/activity-pairing.md.
 *
 * PRIVACY: only accepted friendships where BOTH sides share at least
 * `sessions` are compared (`pairingFriendIds`). GPS is read to decide and
 * dropped: the `activity_pairs.stats` we write hold numbers only.
 */

export type PairRunOptions = {
  fromDate: string
  toDate: string
  /** Restrict to these friends (intersected with the pairing-eligible ones). */
  friendIds?: string[]
  /** Re-evaluate rows that already have the current algorithm version. */
  recompute?: boolean
  /** Compute and report, write nothing. */
  dryRun?: boolean
}

export type PairRunLine = {
  date: string
  sport: string
  titleMine: string
  titleTheirs: string
  friendId: string
  workoutMine: number
  workoutTheirs: number
  decision: PairDecision
}

export type PairRunReport = {
  candidates: number
  evaluated: number
  together: number
  suggested: number
  apart: number
  skipped: number
  rateLimited: boolean
  lines: PairRunLine[]
}

const side = (r: PairingRow): PairCandidateSide => ({
  workoutId: r.id,
  userId: r.userId,
  sport: r.sport,
  startMs: r.startMs,
  elapsedSec: r.elapsedSec,
})

export async function pairActivitiesFor(userId: string, opts: PairRunOptions): Promise<PairRunReport> {
  const report: PairRunReport = {
    candidates: 0,
    evaluated: 0,
    together: 0,
    suggested: 0,
    apart: 0,
    skipped: 0,
    rateLimited: false,
    lines: [],
  }
  const db = useDb()

  let friends = await pairingFriendIds(userId)
  if (opts.friendIds) friends = friends.filter((f) => opts.friendIds!.includes(f))
  if (!friends.length) return report

  const mine = await loadPairingRows([userId], opts.fromDate, opts.toDate)
  const theirs = await loadPairingRows(friends, addDaysIso(opts.fromDate, -1), addDaysIso(opts.toDate, 1))

  const pairs: Array<{ mine: PairingRow; theirs: PairingRow }> = []
  for (const m of mine) {
    for (const t of theirs) if (isTimeCandidate(side(m), side(t))) pairs.push({ mine: m, theirs: t })
  }
  report.candidates = pairs.length
  if (!pairs.length) return report

  // Rows the detector must leave alone (a person decided) or has already judged with this version.
  const ids = [...new Set(pairs.flatMap((p) => [p.mine.id, p.theirs.id]))]
  const P = schema.activityPairs
  const existing = await db
    .select()
    .from(P)
    .where(or(inArray(P.workoutA, ids), inArray(P.workoutB, ids)))
  const known = new Map(existing.map((e) => [`${e.workoutA}|${e.workoutB}`, e]))

  const todo: typeof pairs = []
  for (const p of pairs) {
    const [a, b] = orderPair(side(p.mine), side(p.theirs))
    const e = known.get(`${a.workoutId}|${b.workoutId}`)
    if (e && (e.status === 'dismissed' || e.confirmedBy || (e.algorithmVersion === PAIRING_VERSION && !opts.recompute))) {
      report.skipped++
      continue
    }
    todo.push(p)
  }
  if (!todo.length) return report

  // Tracks: only for pairs where both sides have GPS; concurrency 2, stop on a 429.
  const loader = createTrackLoader()
  const gpsRows = new Map<number, PairingRow>()
  for (const p of todo) {
    if (p.mine.hasLatlng && p.theirs.hasLatlng) {
      gpsRows.set(p.mine.id, p.mine)
      gpsRows.set(p.theirs.id, p.theirs)
    }
  }
  const rowList = [...gpsRows.values()]
  const fetched = await mapLimited(rowList, 2, (r) => loader.load(r))
  report.rateLimited = fetched.rateLimited
  const failed = new Set<number>()
  rowList.forEach((r, i) => {
    if (fetched.results[i] === undefined) failed.add(r.id)
  })

  for (const p of todo) {
    const needsGps = p.mine.hasLatlng && p.theirs.hasLatlng
    if (needsGps && (failed.has(p.mine.id) || failed.has(p.theirs.id))) continue // not evaluated this run
    const ta = needsGps ? await loader.load(p.mine) : null
    const tb = needsGps ? await loader.load(p.theirs) : null
    const [a, b] = orderPair(side(p.mine), side(p.theirs))
    // Tracks must follow the A/B order of the sides.
    const decision = a.workoutId === p.mine.id ? decidePair(a, b, ta, tb) : decidePair(a, b, tb, ta)
    report.evaluated++
    report[decision.status]++
    report.lines.push({
      date: p.mine.workoutDate,
      sport: p.mine.sport,
      titleMine: p.mine.title,
      titleTheirs: p.theirs.title,
      friendId: p.theirs.userId,
      workoutMine: p.mine.id,
      workoutTheirs: p.theirs.id,
      decision,
    })
    if (opts.dryRun) continue
    const values = {
      workoutA: a.workoutId,
      workoutB: b.workoutId,
      userA: a.userId,
      userB: b.userId,
      sport: p.mine.sport,
      status: decision.status,
      method: decision.method,
      togetherSec: decision.togetherSec,
      stats: decision.stats,
      algorithmVersion: PAIRING_VERSION,
    }
    await db
      .insert(P)
      .values(values)
      .onConflictDoUpdate({
        target: [P.workoutA, P.workoutB],
        set: {
          status: values.status,
          method: values.method,
          togetherSec: values.togetherSec,
          stats: values.stats,
          algorithmVersion: values.algorithmVersion,
          updatedAt: new Date(),
        },
        // Two athletes' syncs can race; a person's decision always wins.
        setWhere: and(sql`${P.status} <> 'dismissed'`, sql`${P.confirmedBy} is null`),
      })
  }
  report.lines.sort((x, y) => x.date.localeCompare(y.date))
  return report
}
