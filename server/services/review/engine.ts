import {
  computeReadinessDetail,
  type ReadinessInput,
} from '~~/shared/readiness'
import {
  classifyDistribution,
  estimatePlannedLoad,
  isKeyCategory,
  plannedIntent,
  plannedRpe,
  plannedSportMinutes,
  plannedZoneMinutes,
  sessionCategory,
  sportOf,
  toShare,
  workoutZoneSeconds,
  type ReviewSessionInput,
  type ZoneWorkout,
} from './classify'
import { buildFindings } from './findings'
import type {
  ComplianceBucket,
  ExtraWorkout,
  FatigueSummary,
  RpeMismatch,
  ReviewSport,
  SessionCategory,
  SessionOutcome,
  SessionStatus,
  SportVolume,
  WeeklyReview,
  WeeklyReviewMetrics,
} from './types'

/**
 * Pure weekly-review engine. No DB, no clock: callers load the rows and pass
 * `asOf` (the athlete's local today). Deterministic — same input, same output.
 */

export type ReviewWorkout = ZoneWorkout & {
  id: string
  date: string
  sport: ReviewSport
  title: string
  durationMin: number
  load: number | null
  /** Already range-checked 1–10. */
  rpe: number | null
}

export type ReviewLog = {
  sessionKey: string
  completed: boolean
  skipped: boolean
  rpe: number | null
  actualDurationMin: number | null
}

export type ReviewMatch = {
  /** Reconciliation key: `${sessionKey}_${weekNumber}`. */
  sessionKey: string
  status: 'matched_auto' | 'matched_review' | 'unmatched' | 'manual_locked'
  primaryWorkoutId: string | null
  secondaryWorkoutId: string | null
}

export type ReviewFitnessPoint = { date: string; ctl: number; atl: number; tsb: number }

export type ReviewInput = {
  planId: number
  weekNumber: number
  weekStartDate: string
  phase: string
  isRaceWeek: boolean
  targetMin: number | null
  /** Athlete-local today. */
  asOf: string
  /** The week's effective (merged, non-deleted) sessions. */
  sessions: ReviewSessionInput[]
  logs: ReviewLog[]
  matches: ReviewMatch[]
  /** Every live workout dated inside the week. */
  workouts: ReviewWorkout[]
  fitness: ReviewFitnessPoint[]
  wellness: ReadinessInput[]
  checkin: { sleep: number | null; soreness: number | null; motivation: number | null } | null
}

/** A session is "partial" when less than this share of planned minutes happened. */
export const PARTIAL_RATIO = 0.6
/** Easy sessions with less than this share of zone time in Z1–2 count as creep. */
export const EASY_LOW_PCT_MIN = 75
export const EASY_RPE_LIMIT = 6
/** Minimum zone minutes on a session before its split is trusted. */
const MIN_SESSION_ZONE_MIN = 15

const round1 = (n: number) => Math.round(n * 10) / 10
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : null)

export function addDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + days)
  return d.toISOString().slice(0, 10)
}

function emptyBucket(): ComplianceBucket {
  return { planned: 0, completed: 0, partial: 0, missed: 0, pending: 0, pct: null }
}

function addToBucket(b: ComplianceBucket, status: SessionStatus) {
  b.planned += 1
  b[status] += 1
}

function finishBucket(b: ComplianceBucket): ComplianceBucket {
  const due = b.planned - b.pending
  b.pct = due > 0 ? Math.round(((b.completed + 0.5 * b.partial) / due) * 100) : null
  return b
}

function avg(xs: number[]): number | null {
  return xs.length ? round1(xs.reduce((s, v) => s + v, 0) / xs.length) : null
}

export function computeWeeklyReview(input: ReviewInput): WeeklyReview {
  const weekEnd = addDays(input.weekStartDate, 6)
  const workoutById = new Map(input.workouts.map((w) => [w.id, w]))
  const logByKey = new Map(input.logs.map((l) => [l.sessionKey, l]))
  const matchByKey = new Map(input.matches.map((m) => [m.sessionKey, m]))

  const planned = input.sessions
    .filter((s) => s.type !== 'rest')
    .sort((a, b) => a.scheduledDate.localeCompare(b.scheduledDate) || a.id - b.id)

  const claimed = new Set<string>()
  const sessions: SessionOutcome[] = []

  for (const s of planned) {
    const category = sessionCategory(s)
    const intent = plannedIntent(s)
    const dur = s.durationMin ?? 0
    const log = logByKey.get(s.sessionKey)
    const match = matchByKey.get(`${s.sessionKey}_${s.weekNumber}`)
    const due = s.scheduledDate <= input.asOf

    const matchedIds = match && match.status !== 'unmatched'
      ? [match.primaryWorkoutId, match.secondaryWorkoutId].filter(
          (id): id is string => !!id && workoutById.has(id),
        )
      : []
    const matchedWorkouts = matchedIds.map((id) => workoutById.get(id)!)
    for (const id of matchedIds) claimed.add(id)

    let status: SessionStatus
    let source: SessionOutcome['source'] = 'none'
    let actualMin: number | null = null

    if (log?.skipped && !log.completed) {
      status = 'missed'
      source = 'log'
    } else if (log?.completed) {
      source = 'log'
      actualMin = log.actualDurationMin ?? (matchedWorkouts.length
        ? matchedWorkouts.reduce((t, w) => t + w.durationMin, 0)
        : dur || null)
      status = dur > 0 && actualMin !== null && actualMin / dur < PARTIAL_RATIO ? 'partial' : 'completed'
    } else if (matchedWorkouts.length) {
      source = 'match'
      actualMin = matchedWorkouts.reduce((t, w) => t + w.durationMin, 0)
      status = dur > 0 && actualMin / dur < PARTIAL_RATIO ? 'partial' : 'completed'
    } else if (due && s.scheduledDate < input.asOf) {
      status = 'missed'
    } else {
      status = 'pending'
    }

    // Zone split + RPE
    let low = 0
    let mid = 0
    let high = 0
    for (const w of matchedWorkouts) {
      const z = workoutZoneSeconds(w)
      if (z) {
        low += z.low
        mid += z.mid
        high += z.high
      }
    }
    const zoneMin = (low + mid + high) / 60
    const zones = zoneMin >= MIN_SESSION_ZONE_MIN ? toShare(low, mid, high) : null
    const workoutRpes = matchedWorkouts.map((w) => w.rpe).filter((r): r is number => r !== null)
    const actualRpe = log?.rpe ?? (workoutRpes.length ? round1(workoutRpes.reduce((a, b) => a + b, 0) / workoutRpes.length) : null)

    const isEasyKind = (category === 'easy') && s.type !== 'strength'
    const creepByZone = zones !== null && zones.lowPct < EASY_LOW_PCT_MIN
    const creepByRpe = actualRpe !== null && actualRpe >= EASY_RPE_LIMIT
    const intensityCreep =
      isEasyKind && intent === 'easy' && status !== 'missed' && status !== 'pending' && (creepByZone || creepByRpe)

    sessions.push({
      sessionId: s.id,
      sessionKey: s.sessionKey,
      date: s.scheduledDate,
      dayOfWeek: s.dayOfWeek,
      type: s.type,
      title: s.title,
      category,
      isKey: isKeyCategory(category),
      intent,
      plannedRpe: plannedRpe(s),
      plannedMin: dur,
      actualMin,
      status,
      source,
      matchStatus: match?.status ?? null,
      workoutIds: matchedIds,
      actualRpe,
      zones,
      intensityCreep,
    })
  }

  /* ── Compliance ── */
  const overall = emptyBucket()
  const key = emptyBucket()
  const easy = emptyBucket()
  const byCategory: Partial<Record<SessionCategory, ComplianceBucket>> = {}
  for (const o of sessions) {
    addToBucket(overall, o.status)
    addToBucket(o.isKey ? key : easy, o.status)
    addToBucket((byCategory[o.category] ??= emptyBucket()), o.status)
  }
  finishBucket(overall)
  finishBucket(key)
  finishBucket(easy)
  for (const b of Object.values(byCategory)) finishBucket(b)

  /* ── Volume ── */
  const bySportMap = new Map<ReviewSport, SportVolume>()
  const sportRow = (sport: ReviewSport) => {
    let r = bySportMap.get(sport)
    if (!r) bySportMap.set(sport, (r = { sport, plannedMin: 0, actualMin: 0, actualLoad: 0 }))
    return r
  }
  let plannedMin = 0
  let plannedDueMin = 0
  let plannedLoad = 0
  for (const s of planned) {
    const dur = s.durationMin ?? 0
    plannedMin += dur
    if (s.scheduledDate <= input.asOf) {
      plannedDueMin += dur
      plannedLoad += estimatePlannedLoad(s)
      for (const [sport, min] of Object.entries(plannedSportMinutes(s))) {
        sportRow(sport as ReviewSport).plannedMin += min ?? 0
      }
    }
  }

  let actualMin = 0
  let actualLoad = 0
  const weekWorkouts = input.workouts.filter((w) => w.date >= input.weekStartDate && w.date <= weekEnd)
  for (const w of weekWorkouts) {
    actualMin += w.durationMin
    actualLoad += w.load ?? 0
    const r = sportRow(w.sport)
    r.actualMin += w.durationMin
    r.actualLoad += w.load ?? 0
  }
  // Sessions the athlete logged as done with no synced workout still count.
  for (const o of sessions) {
    if (o.source === 'log' && o.workoutIds.length === 0 && o.actualMin) {
      actualMin += o.actualMin
      sportRow(o.type === 'brick' ? 'bike' : sportOf(o.type)).actualMin += o.actualMin
    }
  }

  const extras: ExtraWorkout[] = weekWorkouts
    .filter((w) => !claimed.has(w.id) && w.durationMin >= 10)
    .map((w) => ({
      workoutId: w.id,
      date: w.date,
      sport: w.sport,
      title: w.title,
      durationMin: w.durationMin,
      load: w.load,
    }))

  const bySport = [...bySportMap.values()]
    .map((r) => ({ ...r, actualLoad: Math.round(r.actualLoad) }))
    .filter((r) => r.plannedMin > 0 || r.actualMin > 0)
    .sort((a, b) => b.plannedMin + b.actualMin - (a.plannedMin + a.actualMin))

  /* ── Intensity distribution (all week workouts with zone data) ── */
  let aLow = 0
  let aMid = 0
  let aHigh = 0
  for (const w of weekWorkouts) {
    const z = workoutZoneSeconds(w)
    if (z) {
      aLow += z.low
      aMid += z.mid
      aHigh += z.high
    }
  }
  const zoneMinutes = Math.round((aLow + aMid + aHigh) / 60)
  const actualShare = toShare(aLow, aMid, aHigh)
  let pLow = 0
  let pMid = 0
  let pHigh = 0
  for (const s of planned) {
    const z = plannedZoneMinutes(s, sessionCategory(s))
    pLow += z.low
    pMid += z.mid
    pHigh += z.high
  }
  const plannedShare = toShare(pLow, pMid, pHigh)
  const plannedZoneMin = pLow + pMid + pHigh

  /* ── RPE ── */
  const mismatches: RpeMismatch[] = []
  for (const o of sessions) {
    if (o.actualRpe === null || o.status === 'missed' || o.status === 'pending') continue
    if (o.intent === 'easy' && o.category === 'easy' && o.type !== 'strength' && o.actualRpe >= EASY_RPE_LIMIT) {
      mismatches.push({ sessionKey: o.sessionKey, title: o.title, date: o.date, kind: 'easy_too_hard', plannedRpe: o.plannedRpe, actualRpe: o.actualRpe })
    } else if (o.intent === 'hard' && o.plannedRpe !== null && o.actualRpe <= o.plannedRpe - 3) {
      mismatches.push({ sessionKey: o.sessionKey, title: o.title, date: o.date, kind: 'hard_too_easy', plannedRpe: o.plannedRpe, actualRpe: o.actualRpe })
    }
  }
  const rpeOf = (pred: (o: SessionOutcome) => boolean) =>
    avg(sessions.filter((o) => pred(o) && o.actualRpe !== null).map((o) => o.actualRpe!))

  /* ── Fatigue ── */
  const fatigue = summarizeFatigue(input, weekEnd)

  const complete = weekEnd < input.asOf
  const metrics: WeeklyReviewMetrics = {
    version: 1,
    planId: input.planId,
    weekNumber: input.weekNumber,
    weekStartDate: input.weekStartDate,
    weekEndDate: weekEnd,
    phase: input.phase,
    isRaceWeek: input.isRaceWeek,
    complete,
    asOf: input.asOf,
    volume: {
      targetMin: input.targetMin,
      plannedMin,
      plannedDueMin,
      actualMin: Math.round(actualMin),
      compliancePct: pct(actualMin, plannedDueMin),
      plannedLoad: Math.round(plannedLoad),
      actualLoad: Math.round(actualLoad),
      loadCompliancePct: pct(actualLoad, plannedLoad),
    },
    bySport,
    compliance: { overall, key, easy, byCategory },
    sessions,
    extras,
    intensity: {
      zoneMinutes,
      actual: actualShare,
      actualModel: classifyDistribution(actualShare, zoneMinutes),
      planned: plannedShare,
      plannedModel: classifyDistribution(plannedShare, plannedZoneMin),
      easyCreepSessions: sessions.filter((o) => o.intensityCreep).length,
    },
    rpe: {
      mismatches,
      avgEasyRpe: rpeOf((o) => !o.isKey && o.type !== 'strength'),
      avgKeyRpe: rpeOf((o) => o.isKey),
    },
    fatigue,
    checkin: input.checkin,
  }

  return { metrics, findings: buildFindings(metrics) }
}

export function summarizeFatigue(input: ReviewInput, weekEnd: string): FatigueSummary {
  const end = weekEnd < input.asOf ? weekEnd : input.asOf
  const series = [...input.fitness].sort((a, b) => a.date.localeCompare(b.date))
  const before = series.filter((p) => p.date < input.weekStartDate)
  const startPt = before[before.length - 1] ?? series.find((p) => p.date >= input.weekStartDate) ?? null
  const inWeek = series.filter((p) => p.date <= end)
  const endPt = inWeek[inWeek.length - 1] ?? null

  const detail = input.wellness.length
    ? computeReadinessDetail(
        input.wellness.filter((w) => !w.date || w.date <= end),
        { today: end },
      )
    : null
  const hrvStatus = detail?.components.hrv.status ?? 'unknown'
  const rhrStatus = detail?.components.restingHr.status ?? 'unknown'

  const atlChangePct =
    startPt && endPt && startPt.atl > 0 ? Math.round(((endPt.atl - startPt.atl) / startPt.atl) * 100) : null
  const tsbEnd = endPt ? round1(endPt.tsb) : null

  let status: FatigueSummary['status'] = 'unknown'
  if (tsbEnd !== null) {
    const strained = hrvStatus === 'below' || rhrStatus === 'above'
    if (tsbEnd < -35 || (tsbEnd < -20 && strained && (atlChangePct ?? 0) > 20)) status = 'overreaching'
    else if (tsbEnd < -25 || (tsbEnd < -10 && strained)) status = 'fatigued'
    else if (tsbEnd < -10) status = 'productive'
    else if (tsbEnd >= 15) status = 'fresh'
    else status = 'balanced'
  }

  return {
    ctlStart: startPt ? round1(startPt.ctl) : null,
    ctlEnd: endPt ? round1(endPt.ctl) : null,
    atlStart: startPt ? round1(startPt.atl) : null,
    atlEnd: endPt ? round1(endPt.atl) : null,
    tsbStart: startPt ? round1(startPt.tsb) : null,
    tsbEnd,
    atlChangePct,
    hrvStatus,
    hrvDeltaPct: detail?.components.hrv.deltaPct ?? null,
    restingHrStatus: rhrStatus,
    readinessScore: detail?.score ?? null,
    status,
  }
}
