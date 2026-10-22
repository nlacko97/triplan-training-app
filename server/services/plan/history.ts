import { and, asc, eq, gte } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { addDays, isoDate, parseISO } from './date'
import type { Activity, Wellness } from '../sync/normalize'
import type { SessionLog } from '../../db/schema/logs'
import { userLiveWorkouts } from '../../utils/workouts'

/**
 * Training-history aggregation for plan personalisation. Turns the raw synced
 * workout / wellness / session-log history into a compact, recency-weighted
 * summary the plan generator can anchor decisions to (volume ramp, long-session
 * caps, recent-race recovery) and hand to the LLM as grounding.
 *
 * Window: last 12 weeks. The most recent 6 weeks are weighted 2× when
 * averaging, so a fitness change in the last month pulls the baseline more
 * than older data. Returns `null` when there's too little history to be
 * representative — callers fall back to the requested-target behaviour.
 */

export const HISTORY_WINDOW_WEEKS = 12
const RECENT_WEEKS = 6
const RECENT_WEIGHT = 2
const OLDER_WEIGHT = 1
const MIN_DATA_WEEKS = 3 // below this we can't personalise reliably

export type TriSport = 'swim' | 'bike' | 'run' | 'strength'
const TRI_SPORTS: TriSport[] = ['swim', 'bike', 'run', 'strength']

export type PerSportHistory = {
  avgWeeklyHours: number
  sessionsPerWeek: number
  longestSessionMin: number
  shareOfTotalPct: number
}

export type HistoryRecentRace = {
  date: string
  sport: TriSport | 'other'
  durationMin: number
  daysBeforeToday: number
}

export type TrainingHistorySummary = {
  windowWeeks: number
  weeksWithData: number
  weekly: {
    avgHours: number
    medianHours: number
    peakHours: number
    avgSessions: number
    consistencyPct: number
  }
  perSport: Record<TriSport, PerSportHistory>
  intensity: { easyPct: number; moderatePct: number; hardPct: number } | null
  form: {
    currentCtl: number | null
    ctlTrend: 'rising' | 'flat' | 'declining' | 'unknown'
    last7dLoad: number
  }
  wellness: {
    avgSleepHours: number | null
    avgHrv: number | null
    avgReadiness: number | null
    redFlags: string[]
  }
  adherence: { completionPct: number | null; mostSkippedSport: TriSport | null }
  recentRaces: HistoryRecentRace[]
}

/* ─────────────────────────── Public entry (DB) ──────────────────────────── */

export async function buildTrainingHistory(
  userId: string,
): Promise<TrainingHistorySummary | null> {
  const db = useDb()
  const today = new Date()
  const windowStart = isoDate(addDays(today, -HISTORY_WINDOW_WEEKS * 7))

  const [workoutRows, wellnessRows, logRows] = await Promise.all([
    db.query.intervalsIcuWorkouts.findMany({
      where: and(
        userLiveWorkouts(userId),
        gte(schema.intervalsIcuWorkouts.workoutDate, windowStart),
      ),
      orderBy: [asc(schema.intervalsIcuWorkouts.workoutDate)],
    }),
    db.query.intervalsIcuWellness.findMany({
      where: and(
        eq(schema.intervalsIcuWellness.userId, userId),
        gte(schema.intervalsIcuWellness.entryDate, isoDate(addDays(today, -21))),
      ),
      orderBy: [asc(schema.intervalsIcuWellness.entryDate)],
    }),
    db.query.sessionLogs.findMany({
      where: and(
        eq(schema.sessionLogs.userId, userId),
        gte(schema.sessionLogs.sessionDate, windowStart),
      ),
    }),
  ])

  const activities = workoutRows.map((r) => r.payload as unknown as Activity)
  const wellness = wellnessRows.map((r) => r.payload as unknown as Wellness)

  return aggregateHistory({ activities, wellness, logs: logRows, todayIso: isoDate(today) })
}

/* ─────────────────────────── Pure aggregation ───────────────────────────── */

export function aggregateHistory(args: {
  activities: Activity[]
  wellness: Wellness[]
  logs: SessionLog[]
  todayIso: string
}): TrainingHistorySummary | null {
  const { activities, wellness, logs, todayIso } = args
  const today = parseISO(todayIso)

  // Bucket activities into "weeks ago" (0 = last 7 days … 11 = 78-84 days ago).
  type Bucket = {
    minutes: number
    sessions: number
    perSport: Record<TriSport, { minutes: number; sessions: number }>
  }
  const buckets = new Map<number, Bucket>()
  const emptyPerSport = (): Record<TriSport, { minutes: number; sessions: number }> => ({
    swim: { minutes: 0, sessions: 0 },
    bike: { minutes: 0, sessions: 0 },
    run: { minutes: 0, sessions: 0 },
    strength: { minutes: 0, sessions: 0 },
  })

  const longestBySport: Record<TriSport, number> = { swim: 0, bike: 0, run: 0, strength: 0 }
  const totalMinBySport: Record<TriSport, number> = { swim: 0, bike: 0, run: 0, strength: 0 }
  const sessionsBySport: Record<TriSport, number> = { swim: 0, bike: 0, run: 0, strength: 0 }
  let totalAllMinutes = 0

  for (const a of activities) {
    if (!a.date) continue
    const daysAgo = Math.floor((today.getTime() - parseISO(a.date).getTime()) / 86_400_000)
    if (daysAgo < 0 || daysAgo >= HISTORY_WINDOW_WEEKS * 7) continue
    const bucketIdx = Math.floor(daysAgo / 7)
    const minutes = (a.durationSec ?? 0) / 60
    if (minutes <= 0) continue

    let bucket = buckets.get(bucketIdx)
    if (!bucket) {
      bucket = { minutes: 0, sessions: 0, perSport: emptyPerSport() }
      buckets.set(bucketIdx, bucket)
    }
    bucket.minutes += minutes
    bucket.sessions += 1
    totalAllMinutes += minutes

    const sport = triSportOf(a.sport)
    if (sport) {
      bucket.perSport[sport].minutes += minutes
      bucket.perSport[sport].sessions += 1
      totalMinBySport[sport] += minutes
      sessionsBySport[sport] += 1
      if (minutes > longestBySport[sport]) longestBySport[sport] = minutes
    }
  }

  const dataBuckets = [...buckets.keys()].sort((a, b) => a - b)
  if (dataBuckets.length < MIN_DATA_WEEKS) return null

  // Weeks considered = span from oldest data bucket to now (capped to window).
  const oldestBucket = dataBuckets[dataBuckets.length - 1]!
  const consideredWeeks = Math.min(HISTORY_WINDOW_WEEKS, oldestBucket + 1)

  // Recency-weighted weekly hours over buckets that actually have data.
  let weightedMinSum = 0
  let weightSum = 0
  let weightedSessSum = 0
  const bucketHours: number[] = []
  let peakMinutes = 0
  let weeksWith3Plus = 0
  for (const idx of dataBuckets) {
    const b = buckets.get(idx)!
    const weight = idx < RECENT_WEEKS ? RECENT_WEIGHT : OLDER_WEIGHT
    weightedMinSum += b.minutes * weight
    weightedSessSum += b.sessions * weight
    weightSum += weight
    bucketHours.push(b.minutes / 60)
    if (b.minutes > peakMinutes) peakMinutes = b.minutes
    if (b.sessions >= 3) weeksWith3Plus += 1
  }

  const avgHours = round1(weightedMinSum / weightSum / 60)
  const avgSessions = round1(weightedSessSum / weightSum)
  const medianHours = round1(median(bucketHours))
  const peakHours = round1(peakMinutes / 60)
  const consistencyPct = Math.round((weeksWith3Plus / consideredWeeks) * 100)

  const perSport = {} as Record<TriSport, PerSportHistory>
  for (const sport of TRI_SPORTS) {
    perSport[sport] = {
      avgWeeklyHours: round1(totalMinBySport[sport] / 60 / consideredWeeks),
      sessionsPerWeek: round1(sessionsBySport[sport] / consideredWeeks),
      longestSessionMin: Math.round(longestBySport[sport]),
      shareOfTotalPct:
        totalAllMinutes > 0 ? Math.round((totalMinBySport[sport] / totalAllMinutes) * 100) : 0,
    }
  }

  return {
    windowWeeks: consideredWeeks,
    weeksWithData: dataBuckets.length,
    weekly: { avgHours, medianHours, peakHours, avgSessions, consistencyPct },
    perSport,
    intensity: computeIntensity(activities, today),
    form: computeForm(activities, today),
    wellness: computeWellness(wellness),
    adherence: computeAdherence(logs),
    recentRaces: computeRecentRaces(activities, today),
  }
}

/* ─────────────────────────── Sub-computations ───────────────────────────── */

function computeIntensity(
  activities: Activity[],
  today: Date,
): TrainingHistorySummary['intensity'] {
  let easy = 0
  let moderate = 0
  let hard = 0
  let classifiedMin = 0
  let totalMin = 0
  for (const a of activities) {
    if (!a.date) continue
    const daysAgo = Math.floor((today.getTime() - parseISO(a.date).getTime()) / 86_400_000)
    if (daysAgo < 0 || daysAgo >= HISTORY_WINDOW_WEEKS * 7) continue
    const minutes = (a.durationSec ?? 0) / 60
    if (minutes <= 0) continue
    totalMin += minutes
    const intensity = a.intensity
    if (intensity == null || intensity <= 0) continue
    classifiedMin += minutes
    if (intensity <= 0.75) easy += minutes
    else if (intensity <= 0.87) moderate += minutes
    else hard += minutes
  }
  // Need a meaningful share of minutes classified to trust the distribution.
  if (classifiedMin <= 0 || totalMin <= 0 || classifiedMin / totalMin < 0.3) return null
  return {
    easyPct: Math.round((easy / classifiedMin) * 100),
    moderatePct: Math.round((moderate / classifiedMin) * 100),
    hardPct: Math.round((hard / classifiedMin) * 100),
  }
}

function computeForm(activities: Activity[], today: Date): TrainingHistorySummary['form'] {
  // intervals.icu carries CTL/ATL per activity — trust it rather than recompute.
  const withCtl = activities
    .filter((a) => a.date && typeof a.ctl === 'number')
    .sort((a, b) => a.date!.localeCompare(b.date!))
  const currentCtl = withCtl.length ? round1(withCtl[withCtl.length - 1]!.ctl!) : null

  let ctlTrend: TrainingHistorySummary['form']['ctlTrend'] = 'unknown'
  if (withCtl.length >= 2 && currentCtl != null) {
    const cutoff = isoDate(addDays(today, -14))
    const prior = [...withCtl].reverse().find((a) => a.date! <= cutoff)
    if (prior && typeof prior.ctl === 'number') {
      const diff = currentCtl - prior.ctl
      if (diff > 2) ctlTrend = 'rising'
      else if (diff < -2) ctlTrend = 'declining'
      else ctlTrend = 'flat'
    }
  }

  const sevenDaysAgo = isoDate(addDays(today, -7))
  const last7dLoad = activities
    .filter((a) => a.date && a.date >= sevenDaysAgo)
    .reduce((sum, a) => sum + (a.trainingLoad ?? 0), 0)

  return { currentCtl, ctlTrend, last7dLoad: Math.round(last7dLoad) }
}

function computeWellness(wellness: Wellness[]): TrainingHistorySummary['wellness'] {
  const recent = wellness.filter((w) => w.date) // already limited to ~21d by query
  const avg = (vals: number[]): number | null =>
    vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null

  const sleepHours = recent
    .map((w) => (w.sleepDurationSec != null ? w.sleepDurationSec / 3600 : null))
    .filter((v): v is number => v != null)
  const hrvs = recent.map((w) => w.hrvRmssd).filter((v): v is number => v != null)
  const readiness = recent.map((w) => w.readiness).filter((v): v is number => v != null)

  const avgSleepHours = sleepHours.length ? round1(avg(sleepHours)!) : null
  const avgHrv = hrvs.length ? Math.round(avg(hrvs)!) : null
  const avgReadiness = readiness.length ? Math.round(avg(readiness)!) : null

  const redFlags: string[] = []
  if (avgSleepHours != null && avgSleepHours < 6.5) {
    redFlags.push(`Average sleep ${avgSleepHours}h is below 6.5h — keep hard days conservative.`)
  }
  if (avgReadiness != null && avgReadiness < 50) {
    redFlags.push(`Readiness averaging ${avgReadiness}/100 — recovery is lagging.`)
  }
  // HRV trend: last 7d vs prior 7-14d.
  const hrvByDate = recent
    .filter((w) => w.hrvRmssd != null)
    .sort((a, b) => a.date.localeCompare(b.date))
  if (hrvByDate.length >= 6) {
    const mid = Math.floor(hrvByDate.length / 2)
    const older = hrvByDate.slice(0, mid).map((w) => w.hrvRmssd!)
    const newer = hrvByDate.slice(mid).map((w) => w.hrvRmssd!)
    const olderAvg = older.reduce((s, v) => s + v, 0) / older.length
    const newerAvg = newer.reduce((s, v) => s + v, 0) / newer.length
    if (olderAvg > 0 && (newerAvg - olderAvg) / olderAvg < -0.08) {
      redFlags.push('HRV trending down over the last week — monitor for accumulating fatigue.')
    }
  }

  return { avgSleepHours, avgHrv, avgReadiness, redFlags }
}

function computeAdherence(logs: SessionLog[]): TrainingHistorySummary['adherence'] {
  const decided = logs.filter((l) => l.completed || l.skipped)
  if (decided.length === 0) return { completionPct: null, mostSkippedSport: null }
  const completed = decided.filter((l) => l.completed).length
  const completionPct = Math.round((completed / decided.length) * 100)

  const skipsBySport = new Map<TriSport, number>()
  for (const l of logs) {
    if (!l.skipped) continue
    const sport = triSportOf(l.sessionType ?? '')
    if (!sport) continue
    skipsBySport.set(sport, (skipsBySport.get(sport) ?? 0) + 1)
  }
  let mostSkippedSport: TriSport | null = null
  let maxSkips = 0
  for (const [sport, count] of skipsBySport) {
    if (count > maxSkips) {
      maxSkips = count
      mostSkippedSport = sport
    }
  }
  return { completionPct, mostSkippedSport }
}

function computeRecentRaces(activities: Activity[], today: Date): HistoryRecentRace[] {
  return activities
    .filter((a) => a.isRace && a.date)
    .map((a) => {
      const daysBeforeToday = Math.floor(
        (today.getTime() - parseISO(a.date).getTime()) / 86_400_000,
      )
      return {
        date: a.date,
        sport: triSportOf(a.sport) ?? ('other' as const),
        durationMin: Math.round((a.durationSec ?? 0) / 60),
        daysBeforeToday,
      }
    })
    .filter((r) => r.daysBeforeToday >= 0 && r.daysBeforeToday < HISTORY_WINDOW_WEEKS * 7)
    .sort((a, b) => a.daysBeforeToday - b.daysBeforeToday)
}

/* ─────────────────────────── Helpers ────────────────────────────────────── */

function triSportOf(raw: string): TriSport | null {
  if (raw === 'swim' || raw === 'bike' || raw === 'run' || raw === 'strength') return raw
  return null
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1]! + sorted[mid]!) / 2 : sorted[mid]!
}
