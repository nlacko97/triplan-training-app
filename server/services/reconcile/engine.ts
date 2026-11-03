/**
 * Reconciliation engine — match planned sessions with synced workouts.
 *
 * Ported from v2's `server/reconciliation.js` (recon-v1.2.0). Pure functions,
 * side-effect free — persistence lives in `persist.ts`, orchestration in
 * `run.ts`. Keeping the engine deterministic means tests don't need a DB and
 * the same logic can be replayed on demand.
 *
 * Algorithm:
 *  1. Score every (planned session, synced workout) pair within ±2 days, using
 *     weighted type/date/duration/title components.
 *  2. Walk the edges greedily in descending score so the best match wins and
 *     no workout is double-counted.
 *  3. Above `auto` threshold → matched_auto; above `review` → matched_review;
 *     otherwise unmatched.
 *  4. Outcome rows merge match data with manual session_log overrides — the
 *     log always wins so the user is never fighting the algorithm.
 */

import type { Activity } from '../sync/normalize'

export const RECONCILIATION_ALGORITHM_VERSION = 'recon-v1.2.0'

export const MATCH_WEIGHTS = Object.freeze({
  type: 0.45,
  date: 0.25,
  duration: 0.2,
  title: 0.1,
})

export const THRESHOLDS = Object.freeze({
  auto: 0.86,
  review: 0.65,
})

export const MATCH_WINDOW = Object.freeze({
  minDays: -1,
  maxDays: 2,
})

const BRICK_COMPOSITE_MAX_GAP_MS = 8 * 60 * 60 * 1000

/* ─────────────────────────── Public types ─────────────────────────── */

export type ReconcileSessionType =
  | 'run'
  | 'bike'
  | 'swim'
  | 'brick'
  | 'strength'
  | 'recovery'
  | 'prep'
  | 'race'
  | 'climbing'
  | 'other'

export type PlannedSessionInput = {
  sessionId: string
  weekNumber: number
  sessionDate: string // YYYY-MM-DD
  type: string
  title?: string | null
  plannedDurationMin?: number | null
  plannedDistanceKm?: number | null
}

export type WorkoutInput = {
  id: string
  type: string
  title?: string | null
  date: string // YYYY-MM-DD
  startTime?: string | null // ISO
  durationMin?: number | null
  distanceKm?: number | null
  avgHr?: number | null
  avgPower?: number | null
  trainingLoad?: number | null
  rpe?: number | null
}

export type ManualLogInput = {
  sessionKey: string
  weekNumber: number
  completed?: boolean | null
  skipped?: boolean | null
  rpe?: number | null
  notes?: string | null
  actualDurationMin?: number | null
  actualDistanceKm?: number | null
  actualDistanceM?: number | null
  actualAvgHr?: number | null
  actualAvgPower?: number | null
  actualNpPower?: number | null
  actualTss?: number | null
}

export type MatchStatus = 'matched_auto' | 'matched_review' | 'unmatched' | 'manual_locked'

export type MatchRow = {
  sessionKey: string
  sessionId: string
  weekNumber: number
  status: MatchStatus
  confidence: number | null
  primaryWorkoutId: string | null
  secondaryWorkoutId: string | null
  candidateWorkoutIds: string[]
  reasonCodes: string[]
  algorithmVersion: string
  matchedAt: string | null
  updatedAt: string
}

export type TaskType = 'review_match' | 'missing_rpe' | 'confirm_skip'

export type TaskRow = {
  id: string
  type: TaskType
  status: 'open' | 'resolved' | 'dismissed'
  sessionKey: string
  payload: Record<string, unknown>
  createdAt: string
  resolvedAt: string | null
}

export type OutcomeRow = {
  sessionId: string
  sessionKey: string
  weekNumber: number
  sessionDate: string
  sessionType: string
  plannedDurationMin: number | null
  plannedDistanceKm: number | null
  completed: 0 | 1
  skipped: 0 | 1
  actualDurationMin: number | null
  actualDistanceKm: number | null
  actualDistanceM: number | null
  actualAvgHr: number | null
  actualAvgPower: number | null
  actualNpPower: number | null
  actualTss: number | null
  rpe: number | null
  notes: string | null
  resolutionSource:
    | 'manual'
    | 'intervals_auto'
    | 'intervals_reviewed'
    | 'unresolved'
  matchedWorkoutId: string | null
  secondaryWorkoutId: string | null
  matchConfidence: number | null
  adherenceScore: number | null
  adherenceStatus:
    | 'on_target'
    | 'close'
    | 'partial'
    | 'off_target'
    | 'completed'
    | 'incomplete'
    | 'skipped'
  needsReview: boolean
  needsInput: boolean
  matchStatus: MatchStatus
}

export type ReconcileResult = {
  algorithmVersion: string
  plannedSessions: NormalizedPlannedSession[]
  workoutIndex: WorkoutIndex
  matches: Record<string, MatchRow>
  tasks: Record<string, TaskRow>
  outcomes: OutcomeRow[]
  summary: {
    processedSessions: number
    autoMatched: number
    reviewRequired: number
    needsInput: number
    manualLocked: number
    unmatched: number
    openTasks: number
    totalTasks: number
    totalOutcomes: number
  }
}

export type ReconcileInput = {
  plannedSessions: PlannedSessionInput[]
  workouts: WorkoutInput[]
  manualLogs?: ManualLogInput[]
  existingMatches?: Record<string, MatchRow>
  existingTasks?: Record<string, TaskRow>
  autoThreshold?: number
  reviewThreshold?: number
  todayIso?: string
}

/* ─────────────────────────── Internal types ───────────────────────── */

export type NormalizedPlannedSession = {
  sessionKey: string
  sessionId: string
  weekNumber: number
  sessionDate: string
  sessionType: ReconcileSessionType
  title: string
  plannedDurationMin: number | null
  plannedDistanceKm: number | null
}

type WorkoutSummary = {
  workoutId: string
  type: ReconcileSessionType
  title: string
  date: string
  startMs: number | null
  durationMin: number | null
  distanceKm: number | null
  avgHr: number | null
  avgPower: number | null
  trainingLoad: number | null
  rpe: number | null
}

export type WorkoutIndex = {
  workouts: WorkoutSummary[]
  byId: Record<string, WorkoutSummary>
  byType: Record<string, WorkoutSummary[]>
  byDate: Record<string, WorkoutSummary[]>
}

type Candidate = {
  kind: 'single' | 'composite'
  candidateId: string
  workoutIds: string[]
  primaryWorkoutId: string
  secondaryWorkoutId: string | null
  title: string
  dayDiff: number
  typeScore: number
  durationMin: number | null
  distanceKm: number | null
  midpointDeltaMs: number
  raceBonus: number
  // computed by scoreCandidate
  score: number
  reasonCodes: string[]
  durationDeltaMin: number
  dateDistance: number
}

/* ─────────────────────────── Small helpers ───────────────────────── */

function toNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value))
}

function normalizeIsoDate(value: unknown): string | null {
  const raw = String(value ?? '').trim()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null
  const parsed = new Date(`${raw}T00:00:00Z`)
  if (Number.isNaN(parsed.getTime())) return null
  return raw
}

function toDateMs(isoDate: string | null): number | null {
  const normalized = normalizeIsoDate(isoDate)
  if (!normalized) return null
  return Date.parse(`${normalized}T00:00:00Z`)
}

function toDateTimeMs(value: unknown, dateFallback: string | null = null): number | null {
  const raw = String(value ?? '').trim()
  if (raw) {
    const candidate = raw.endsWith('Z') ? raw : `${raw}Z`
    const parsed = Date.parse(candidate)
    if (Number.isFinite(parsed)) return parsed
  }
  const fallback = toDateMs(dateFallback)
  return Number.isFinite(fallback) ? fallback : null
}

function diffDays(targetIso: string, candidateIso: string): number | null {
  const left = toDateMs(targetIso)
  const right = toDateMs(candidateIso)
  if (left === null || right === null) return null
  return Math.round((right - left) / 86_400_000)
}

function normalizeSessionType(type: unknown): ReconcileSessionType {
  const raw = String(type ?? '').trim().toLowerCase()
  if (raw === 'running') return 'run'
  if (raw === 'cycling') return 'bike'
  if (raw === 'swimming') return 'swim'
  if (
    raw === 'run' ||
    raw === 'bike' ||
    raw === 'swim' ||
    raw === 'brick' ||
    raw === 'strength' ||
    raw === 'recovery' ||
    raw === 'prep' ||
    raw === 'race' ||
    raw === 'climbing'
  ) {
    return raw
  }
  return 'other'
}

function tokenize(text: unknown): string[] {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .map((p) => p.trim())
    .filter((p) => p.length > 2)
}

function titleSimilarity(plannedTitle: string, workoutTitle: string): number {
  const left = tokenize(plannedTitle)
  const right = tokenize(workoutTitle)
  if (!left.length || !right.length) return 0.5
  const rightSet = new Set(right)
  let overlap = 0
  for (const token of left) if (rightSet.has(token)) overlap += 1
  return clamp(overlap / Math.max(left.length, right.length), 0, 1)
}

function dateScoreFromDiff(dayDiff: number | null): number {
  if (dayDiff === null) return 0
  if (dayDiff === 0) return 1
  if (dayDiff === 1) return 0.85
  if (dayDiff === -1) return 0.75
  if (dayDiff === 2) return 0.65
  return 0
}

function durationScore(plannedMin: number | null, actualMin: number | null): number {
  if (!plannedMin || !actualMin) return 0.6
  const error = Math.abs(actualMin - plannedMin) / Math.max(plannedMin, actualMin, 1)
  return clamp(1 - error, 0, 1)
}

function normalizeRpeValue(value: unknown): number | null {
  const numeric = toNumber(value)
  if (numeric === null) return null
  if (numeric < 1 || numeric > 10) return null
  return Math.round(numeric * 10) / 10
}

/* ─────────────────────────── Compatibility ───────────────────────── */

function compatibilityScore(
  sessionType: ReconcileSessionType,
  workoutType: ReconcileSessionType,
  isComposite: boolean,
): number {
  if (isComposite && sessionType === 'brick') return 1

  const rules: Record<string, Record<string, number>> = {
    run: { run: 1 },
    bike: { bike: 1 },
    swim: { swim: 1 },
    strength: { strength: 1 },
    climbing: { climbing: 1 },
    recovery: { recovery: 1, strength: 0.7 },
    prep: { run: 0.85, bike: 0.85, swim: 0.85, recovery: 0.7, strength: 0.6, climbing: 0.6 },
    race: { run: 0.9, bike: 0.9, swim: 0.9, brick: 0.9, strength: 0.35, climbing: 0.25, recovery: 0.2 },
    brick: { brick: 1, bike: 0.7, run: 0.7 },
  }

  return toNumber(rules[sessionType]?.[workoutType]) ?? 0
}

function hasManualOverride(log: ManualLogInput | null | undefined): boolean {
  if (!log) return false
  if (log.completed === true || log.skipped === true) return true
  if (normalizeRpeValue(log.rpe) !== null) return true
  if (String(log.notes ?? '').trim()) return true
  const fields: Array<keyof ManualLogInput> = [
    'actualDurationMin',
    'actualDistanceKm',
    'actualDistanceM',
    'actualAvgHr',
    'actualAvgPower',
    'actualNpPower',
    'actualTss',
  ]
  return fields.some((f) => toNumber(log[f]) !== null)
}

/* ─────────────────────────── Builders ───────────────────────── */

function parsePlannedDuration(s: PlannedSessionInput): number | null {
  const explicit = toNumber(s.plannedDurationMin)
  if (explicit !== null && explicit > 0) return explicit
  return null
}

function parsePlannedDistance(s: PlannedSessionInput): number | null {
  const explicit = toNumber(s.plannedDistanceKm)
  if (explicit !== null && explicit > 0) return explicit
  return null
}

export function buildEffectivePlannedSessions(
  planned: PlannedSessionInput[],
): NormalizedPlannedSession[] {
  return planned
    .map((session): NormalizedPlannedSession | null => {
      const sessionId = String(session.sessionId ?? '').trim()
      const weekNumber = Number(session.weekNumber)
      const sessionDate = normalizeIsoDate(session.sessionDate)
      const sessionType = normalizeSessionType(session.type)
      if (!sessionId || !Number.isFinite(weekNumber) || !sessionDate) return null
      if (sessionType === 'other' && String(session.type).toLowerCase() === 'rest') return null
      return {
        sessionKey: `${sessionId}_${weekNumber}`,
        sessionId,
        weekNumber,
        sessionDate,
        sessionType,
        title: String(session.title ?? '').trim(),
        plannedDurationMin: parsePlannedDuration(session),
        plannedDistanceKm: parsePlannedDistance(session),
      }
    })
    .filter((v): v is NormalizedPlannedSession => v !== null)
    .sort((a, b) => {
      if (a.weekNumber !== b.weekNumber) return a.weekNumber - b.weekNumber
      const dateSort = a.sessionDate.localeCompare(b.sessionDate)
      if (dateSort !== 0) return dateSort
      return a.sessionId.localeCompare(b.sessionId)
    })
}

export function buildWorkoutCandidateIndex(workouts: WorkoutInput[]): WorkoutIndex {
  const normalized: WorkoutSummary[] = []
  const byId: Record<string, WorkoutSummary> = {}
  const byType: Record<string, WorkoutSummary[]> = {}
  const byDate: Record<string, WorkoutSummary[]> = {}

  for (const workout of workouts) {
    const workoutId = String(workout.id ?? '').trim()
    if (!workoutId) continue
    const date = normalizeIsoDate(workout.date)
    if (!date) continue
    const type = normalizeSessionType(workout.type)
    const summary: WorkoutSummary = {
      workoutId,
      type,
      title: String(workout.title ?? '').trim(),
      date,
      startMs: toDateTimeMs(workout.startTime, date),
      durationMin: toNumber(workout.durationMin),
      distanceKm: toNumber(workout.distanceKm),
      avgHr: toNumber(workout.avgHr),
      avgPower: toNumber(workout.avgPower),
      trainingLoad: toNumber(workout.trainingLoad),
      rpe: normalizeRpeValue(workout.rpe),
    }
    normalized.push(summary)
    byId[workoutId] = summary
    ;(byType[type] ??= []).push(summary)
    ;(byDate[date] ??= []).push(summary)
  }
  return { workouts: normalized, byId, byType, byDate }
}

/* ─────────────────────────── Scoring ───────────────────────── */

function scoreCandidate(session: NormalizedPlannedSession, candidate: Omit<Candidate, 'score' | 'reasonCodes' | 'durationDeltaMin' | 'dateDistance'>): Candidate {
  const typeComponent = clamp(candidate.typeScore, 0, 1)
  const dateComponent = dateScoreFromDiff(candidate.dayDiff)
  const durationComponent = durationScore(session.plannedDurationMin, candidate.durationMin)
  const titleComponent = titleSimilarity(session.title, candidate.title)
  const raceBonus =
    session.sessionType === 'race'
      ? Math.max(0, Math.min(0.06, candidate.raceBonus || 0))
      : 0

  const score =
    typeComponent * MATCH_WEIGHTS.type +
    dateComponent * MATCH_WEIGHTS.date +
    durationComponent * MATCH_WEIGHTS.duration +
    titleComponent * MATCH_WEIGHTS.title +
    raceBonus

  const reasonCodes: string[] = []
  if (typeComponent >= 0.99) reasonCodes.push('type_exact')
  else if (typeComponent >= 0.7) reasonCodes.push('type_compatible')
  else reasonCodes.push('type_weak')

  if (dateComponent >= 1) reasonCodes.push('date_exact')
  else if (dateComponent >= 0.8) reasonCodes.push('date_near')
  else if (dateComponent > 0) reasonCodes.push('date_far')
  else reasonCodes.push('date_outside')

  if (durationComponent >= 0.8) reasonCodes.push('duration_close')
  else if (durationComponent >= 0.55) reasonCodes.push('duration_reasonable')
  else reasonCodes.push('duration_far')

  if (titleComponent >= 0.5) reasonCodes.push('title_overlap')
  if (raceBonus > 0) reasonCodes.push('race_bonus')

  return {
    ...candidate,
    score: Math.round(clamp(score, 0, 1) * 1000) / 1000,
    reasonCodes,
    durationDeltaMin:
      session.plannedDurationMin && candidate.durationMin
        ? Math.abs(candidate.durationMin - session.plannedDurationMin)
        : 9999,
    dateDistance: candidate.dayDiff === null ? 9999 : Math.abs(candidate.dayDiff),
  }
}

function listSingleCandidates(
  session: NormalizedPlannedSession,
  workoutIndex: WorkoutIndex,
): Candidate[] {
  const out: Candidate[] = []
  for (const workout of workoutIndex.workouts) {
    const dayDiff = diffDays(session.sessionDate, workout.date)
    if (
      dayDiff === null ||
      dayDiff < MATCH_WINDOW.minDays ||
      dayDiff > MATCH_WINDOW.maxDays
    )
      continue

    const typeScore = compatibilityScore(session.sessionType, workout.type, false)
    if (typeScore <= 0) continue
    // On another day the length has to roughly agree: a 14′ core session two
    // days later is not the planned 40′ gym session.
    if (dayDiff !== 0 && durationScore(session.plannedDurationMin, workout.durationMin) < 0.5) continue

    const plannedMidday = (toDateMs(session.sessionDate) ?? 0) + 12 * 60 * 60 * 1000
    const startMs = workout.startMs ?? null
    const midpointDeltaMs =
      Number.isFinite(plannedMidday) && Number.isFinite(startMs)
        ? Math.abs((startMs as number) - plannedMidday)
        : Number.MAX_SAFE_INTEGER

    const raceBonus =
      session.sessionType === 'race' && /race|tt|time trial|event|triathlon|marathon|half/i.test(workout.title)
        ? 0.06
        : 0

    out.push(
      scoreCandidate(session, {
        kind: 'single',
        candidateId: `${session.sessionKey}__single__${workout.workoutId}`,
        workoutIds: [workout.workoutId],
        primaryWorkoutId: workout.workoutId,
        secondaryWorkoutId: null,
        title: workout.title,
        dayDiff,
        typeScore,
        durationMin: workout.durationMin,
        distanceKm: workout.distanceKm,
        midpointDeltaMs,
        raceBonus,
      }),
    )
  }
  return out
}

function listBrickCompositeCandidates(
  session: NormalizedPlannedSession,
  workoutIndex: WorkoutIndex,
): Candidate[] {
  if (session.sessionType !== 'brick') return []

  const bikes = workoutIndex.workouts.filter((w) => {
    if (w.type !== 'bike') return false
    const dayDiff = diffDays(session.sessionDate, w.date)
    return (
      dayDiff !== null && dayDiff >= MATCH_WINDOW.minDays && dayDiff <= MATCH_WINDOW.maxDays
    )
  })
  const runs = workoutIndex.workouts.filter((w) => {
    if (w.type !== 'run') return false
    const dayDiff = diffDays(session.sessionDate, w.date)
    return (
      dayDiff !== null && dayDiff >= MATCH_WINDOW.minDays && dayDiff <= MATCH_WINDOW.maxDays
    )
  })

  const composites: Candidate[] = []
  for (const bike of bikes) {
    for (const run of runs) {
      const sameDay = bike.date === run.date
      const isCloseInTime =
        bike.startMs !== null && run.startMs !== null
          ? Math.abs(run.startMs - bike.startMs) <= BRICK_COMPOSITE_MAX_GAP_MS
          : sameDay
      if (!isCloseInTime) continue

      const avgDuration = [bike.durationMin, run.durationMin]
        .map((v) => toNumber(v))
        .filter((v): v is number => v !== null)
        .reduce((sum, v) => sum + v, 0)
      const dayDiffBike = diffDays(session.sessionDate, bike.date) ?? 0
      const dayDiffRun = diffDays(session.sessionDate, run.date) ?? 0
      const blendedDiff = Math.round(((dayDiffBike + dayDiffRun) / 2) * 1000) / 1000

      const midpointDeltaMs =
        bike.startMs !== null && run.startMs !== null
          ? Math.abs(
              (bike.startMs + run.startMs) / 2 -
                ((toDateMs(session.sessionDate) ?? 0) + 12 * 60 * 60 * 1000),
            )
          : Number.MAX_SAFE_INTEGER

      composites.push(
        scoreCandidate(session, {
          kind: 'composite',
          candidateId: `${session.sessionKey}__brick__${bike.workoutId}__${run.workoutId}`,
          workoutIds: [bike.workoutId, run.workoutId],
          primaryWorkoutId: bike.workoutId,
          secondaryWorkoutId: run.workoutId,
          title: `${bike.title || 'Bike'} + ${run.title || 'Run'}`,
          dayDiff: blendedDiff,
          typeScore: compatibilityScore('brick', 'brick', true),
          durationMin: avgDuration > 0 ? avgDuration : null,
          distanceKm: (bike.distanceKm ?? 0) + (run.distanceKm ?? 0),
          midpointDeltaMs,
          raceBonus: 0,
        }),
      )
    }
  }
  return composites
}

/* ─────────────────────────── Assignment ───────────────────────── */

type AssignArgs = {
  manualLogsByKey: Record<string, ManualLogInput>
  existingMatches: Record<string, MatchRow>
  autoThreshold: number
  reviewThreshold: number
}

function assignMatches(
  planned: NormalizedPlannedSession[],
  workoutIndex: WorkoutIndex,
  args: AssignArgs,
) {
  const matches: Record<string, MatchRow> = {}
  const summary = {
    processedSessions: planned.length,
    autoMatched: 0,
    reviewRequired: 0,
    needsInput: 0,
    manualLocked: 0,
    unmatched: 0,
  }

  const candidateMap: Record<string, Candidate[]> = {}
  const allEdges: Array<{ session: NormalizedPlannedSession; candidate: Candidate }> = []
  const assigned = new Set<string>()
  const usedWorkouts = new Set<string>()

  // Sessions ticked done before any activity was paired: still locked, but
  // they take the best free activity instead of staying empty forever.
  const lockedEmpty = new Set<string>()

  for (const session of planned) {
    const existing = args.existingMatches[session.sessionKey] ?? null
    const manualLog = args.manualLogsByKey[session.sessionKey] ?? null
    const existingReasons = existing?.reasonCodes ?? []

    if (hasManualOverride(manualLog) && manualLog?.completed === true && !existing?.primaryWorkoutId) {
      lockedEmpty.add(session.sessionKey)
    } else if (hasManualOverride(manualLog)) {
      // A locked session keeps its activity, so nothing else may take it.
      if (existing?.primaryWorkoutId) usedWorkouts.add(existing.primaryWorkoutId)
      if (existing?.secondaryWorkoutId) usedWorkouts.add(existing.secondaryWorkoutId)
      matches[session.sessionKey] = {
        sessionKey: session.sessionKey,
        sessionId: session.sessionId,
        weekNumber: session.weekNumber,
        status: 'manual_locked',
        confidence: existing?.confidence ?? null,
        primaryWorkoutId: existing?.primaryWorkoutId ?? null,
        secondaryWorkoutId: existing?.secondaryWorkoutId ?? null,
        candidateWorkoutIds: existing?.candidateWorkoutIds ?? [],
        reasonCodes: ['manual_override_locked'],
        algorithmVersion: RECONCILIATION_ALGORITHM_VERSION,
        matchedAt: existing?.matchedAt ?? null,
        updatedAt: new Date().toISOString(),
      }
      summary.manualLocked += 1
      continue
    }

    if (
      !lockedEmpty.has(session.sessionKey) &&
      existing?.status === 'matched_auto' &&
      existing.primaryWorkoutId &&
      existingReasons.includes('accepted_review')
    ) {
      const primary = workoutIndex.byId[existing.primaryWorkoutId]
      const secondary = existing.secondaryWorkoutId
        ? workoutIndex.byId[existing.secondaryWorkoutId]
        : null
      if (primary && (!existing.secondaryWorkoutId || secondary)) {
        matches[session.sessionKey] = {
          ...existing,
          algorithmVersion: RECONCILIATION_ALGORITHM_VERSION,
          updatedAt: new Date().toISOString(),
          reasonCodes: Array.from(new Set([...existingReasons, 'accepted_review'])),
        }
        usedWorkouts.add(existing.primaryWorkoutId)
        if (existing.secondaryWorkoutId) usedWorkouts.add(existing.secondaryWorkoutId)
        assigned.add(session.sessionKey)
        summary.autoMatched += 1
        continue
      }
    }

    if (!lockedEmpty.has(session.sessionKey) && existing?.status === 'unmatched' && existingReasons.includes('rejected_review')) {
      matches[session.sessionKey] = {
        sessionKey: session.sessionKey,
        sessionId: session.sessionId,
        weekNumber: session.weekNumber,
        status: 'unmatched',
        confidence: existing.confidence ?? null,
        primaryWorkoutId: null,
        secondaryWorkoutId: null,
        candidateWorkoutIds: existing.candidateWorkoutIds ?? [],
        reasonCodes: Array.from(new Set([...existingReasons, 'rejected_review'])),
        algorithmVersion: RECONCILIATION_ALGORITHM_VERSION,
        matchedAt: null,
        updatedAt: new Date().toISOString(),
      }
      assigned.add(session.sessionKey)
      summary.unmatched += 1
      continue
    }

    const candidates = [
      ...listSingleCandidates(session, workoutIndex),
      ...listBrickCompositeCandidates(session, workoutIndex),
    ].sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      if (a.durationDeltaMin !== b.durationDeltaMin)
        return a.durationDeltaMin - b.durationDeltaMin
      if (a.midpointDeltaMs !== b.midpointDeltaMs) return a.midpointDeltaMs - b.midpointDeltaMs
      return a.primaryWorkoutId.localeCompare(b.primaryWorkoutId)
    })

    candidateMap[session.sessionKey] = candidates
    for (const candidate of candidates) {
      if (candidate.score < args.reviewThreshold) continue
      allEdges.push({ session, candidate })
    }
  }

  allEdges.sort((l, r) => {
    if (r.candidate.score !== l.candidate.score) return r.candidate.score - l.candidate.score
    if (l.candidate.durationDeltaMin !== r.candidate.durationDeltaMin) {
      return l.candidate.durationDeltaMin - r.candidate.durationDeltaMin
    }
    if (l.candidate.midpointDeltaMs !== r.candidate.midpointDeltaMs) {
      return l.candidate.midpointDeltaMs - r.candidate.midpointDeltaMs
    }
    return l.candidate.primaryWorkoutId.localeCompare(r.candidate.primaryWorkoutId)
  })

  const chosen: Record<string, Candidate> = {}
  for (const { session, candidate } of allEdges) {
    if (assigned.has(session.sessionKey)) continue
    const blocked = candidate.workoutIds.some((id) => usedWorkouts.has(id))
    if (blocked) continue
    assigned.add(session.sessionKey)
    candidate.workoutIds.forEach((id) => usedWorkouts.add(id))
    chosen[session.sessionKey] = candidate
  }

  for (const session of planned) {
    if (matches[session.sessionKey]) continue
    const candidates = candidateMap[session.sessionKey] ?? []
    const choice = chosen[session.sessionKey] ?? null

    if (lockedEmpty.has(session.sessionKey)) {
      const existing = args.existingMatches[session.sessionKey] ?? null
      matches[session.sessionKey] = {
        sessionKey: session.sessionKey,
        sessionId: session.sessionId,
        weekNumber: session.weekNumber,
        status: 'manual_locked',
        confidence: choice?.score ?? existing?.confidence ?? null,
        primaryWorkoutId: choice?.primaryWorkoutId ?? null,
        secondaryWorkoutId: choice?.secondaryWorkoutId ?? null,
        candidateWorkoutIds: choice?.workoutIds ?? [],
        reasonCodes: choice ? ['manual_override_locked', 'attached_to_log'] : ['manual_override_locked'],
        algorithmVersion: RECONCILIATION_ALGORITHM_VERSION,
        matchedAt: choice ? new Date().toISOString() : (existing?.matchedAt ?? null),
        updatedAt: new Date().toISOString(),
      }
      summary.manualLocked += 1
      continue
    }

    if (!choice) {
      const best = candidates[0] ?? null
      matches[session.sessionKey] = {
        sessionKey: session.sessionKey,
        sessionId: session.sessionId,
        weekNumber: session.weekNumber,
        status: 'unmatched',
        confidence: best?.score ?? null,
        primaryWorkoutId: null,
        secondaryWorkoutId: null,
        candidateWorkoutIds: candidates
          .slice(0, 5)
          .flatMap((c) => c.workoutIds)
          .filter(Boolean),
        reasonCodes: best ? ['no_unique_candidate_available'] : ['no_candidate_found'],
        algorithmVersion: RECONCILIATION_ALGORITHM_VERSION,
        matchedAt: null,
        updatedAt: new Date().toISOString(),
      }
      summary.unmatched += 1
      continue
    }

    const isAuto = choice.score >= args.autoThreshold
    matches[session.sessionKey] = {
      sessionKey: session.sessionKey,
      sessionId: session.sessionId,
      weekNumber: session.weekNumber,
      status: isAuto ? 'matched_auto' : 'matched_review',
      confidence: choice.score,
      primaryWorkoutId: choice.primaryWorkoutId,
      secondaryWorkoutId: choice.secondaryWorkoutId,
      candidateWorkoutIds: choice.workoutIds,
      reasonCodes: choice.reasonCodes,
      algorithmVersion: RECONCILIATION_ALGORITHM_VERSION,
      matchedAt: isAuto ? new Date().toISOString() : null,
      updatedAt: new Date().toISOString(),
    }
    if (isAuto) summary.autoMatched += 1
    else summary.reviewRequired += 1
  }

  return { matches, summary }
}

/* ─────────────────────────── Tasks ───────────────────────── */

export function createTaskId(type: TaskType, sessionKey: string): string {
  const cleaned = sessionKey.replace(/[^a-zA-Z0-9_]/g, '_')
  return `task_${type}_${cleaned}`
}

function buildTasks(
  planned: NormalizedPlannedSession[],
  matches: Record<string, MatchRow>,
  workoutIndex: WorkoutIndex,
  args: { manualLogsByKey: Record<string, ManualLogInput>; existingTasks: Record<string, TaskRow>; todayIso: string },
): Record<string, TaskRow> {
  const tasks: Record<string, TaskRow> = {}

  for (const session of planned) {
    const match = matches[session.sessionKey]
    if (!match) continue
    const candidates: Array<{ type: TaskType; payload: Record<string, unknown> }> = []

    if (match.status === 'matched_review') {
      candidates.push({
        type: 'review_match',
        payload: {
          sessionId: session.sessionId,
          weekNumber: session.weekNumber,
          sessionType: session.sessionType,
          confidence: match.confidence,
          primaryWorkoutId: match.primaryWorkoutId,
          secondaryWorkoutId: match.secondaryWorkoutId,
          candidateWorkoutIds: match.candidateWorkoutIds,
        },
      })
    }

    if (match.status === 'matched_auto') {
      const manualLog = args.manualLogsByKey[session.sessionKey] ?? null
      const manualRpe = normalizeRpeValue(manualLog?.rpe)
      const primary = match.primaryWorkoutId ? workoutIndex.byId[match.primaryWorkoutId] : null
      const secondary = match.secondaryWorkoutId
        ? workoutIndex.byId[match.secondaryWorkoutId]
        : null
      const hasSyncedRpe =
        normalizeRpeValue(primary?.rpe) !== null || normalizeRpeValue(secondary?.rpe) !== null

      if (manualRpe === null && !hasSyncedRpe) {
        candidates.push({
          type: 'missing_rpe',
          payload: {
            sessionId: session.sessionId,
            weekNumber: session.weekNumber,
            matchedWorkoutId: match.primaryWorkoutId,
            secondaryWorkoutId: match.secondaryWorkoutId,
            suggestedMin: 1,
            suggestedMax: 10,
          },
        })
      }
    }

    if (match.status === 'unmatched' && args.todayIso && session.sessionDate < args.todayIso) {
      candidates.push({
        type: 'confirm_skip',
        payload: {
          sessionId: session.sessionId,
          weekNumber: session.weekNumber,
          sessionDate: session.sessionDate,
          sessionType: session.sessionType,
          reason: 'No synced workout matched near the scheduled date',
        },
      })
    }

    for (const entry of candidates) {
      const id = createTaskId(entry.type, session.sessionKey)
      const previous = args.existingTasks[id]
      const status =
        previous?.status === 'resolved' || previous?.status === 'dismissed'
          ? previous.status
          : 'open'
      tasks[id] = {
        id,
        type: entry.type,
        status,
        sessionKey: session.sessionKey,
        payload: {
          ...(previous?.payload ?? {}),
          ...entry.payload,
        },
        createdAt: previous?.createdAt ?? new Date().toISOString(),
        resolvedAt:
          status === 'open' ? null : previous?.resolvedAt ?? new Date().toISOString(),
      }
    }
  }

  return tasks
}

/* ─────────────────────────── Outcomes ───────────────────────── */

function adherenceFromCloseness(closeness: number | null): number | null {
  if (closeness === null) return null
  return Math.round(clamp(closeness, 0, 1) * 100)
}

function closenessScore(planned: number | null | undefined, actual: number | null | undefined): number | null {
  const p = toNumber(planned)
  const a = toNumber(actual)
  if (p === null || a === null || p <= 0 || a <= 0) return null
  return clamp(1 - Math.abs(a - p) / p, 0, 1)
}

function deriveAdherence(
  session: NormalizedPlannedSession,
  metrics: { durationMin: number | null; distanceKm: number | null },
  opts: { completed: 0 | 1; skipped: 0 | 1; matchConfidence: number | null },
): { adherenceScore: number | null; adherenceStatus: OutcomeRow['adherenceStatus'] } {
  if (opts.skipped) return { adherenceScore: 0, adherenceStatus: 'skipped' }
  if (!opts.completed) return { adherenceScore: null, adherenceStatus: 'incomplete' }

  const dur = closenessScore(session.plannedDurationMin, metrics.durationMin)
  const dist = closenessScore(session.plannedDistanceKm, metrics.distanceKm)
  let base: number | null = null
  if (dur !== null && dist !== null) base = dur * 0.6 + dist * 0.4
  else if (dur !== null) base = dur
  else if (dist !== null) base = dist
  else if (opts.matchConfidence !== null) base = clamp(opts.matchConfidence, 0, 1)

  const score = adherenceFromCloseness(base)
  if (score === null) return { adherenceScore: null, adherenceStatus: 'completed' }
  if (score >= 85) return { adherenceScore: score, adherenceStatus: 'on_target' }
  if (score >= 70) return { adherenceScore: score, adherenceStatus: 'close' }
  if (score >= 50) return { adherenceScore: score, adherenceStatus: 'partial' }
  return { adherenceScore: score, adherenceStatus: 'off_target' }
}

function deriveCompositeMetrics(
  primary: WorkoutSummary | null,
  secondary: WorkoutSummary | null,
) {
  const dur1 = primary?.durationMin ?? 0
  const dur2 = secondary?.durationMin ?? 0
  const total = dur1 + dur2
  const weighted = (a: number | null | undefined, b: number | null | undefined): number | null => {
    const x = toNumber(a)
    const y = toNumber(b)
    if (x === null && y === null) return null
    if (!total) return x ?? y
    return ((x ?? 0) * dur1) / total + ((y ?? 0) * dur2) / total
  }
  return {
    durationMin: total > 0 ? total : null,
    distanceKm: (primary?.distanceKm ?? 0) + (secondary?.distanceKm ?? 0),
    avgHr: weighted(primary?.avgHr, secondary?.avgHr),
    avgPower: weighted(primary?.avgPower, secondary?.avgPower),
    trainingLoad: (primary?.trainingLoad ?? 0) + (secondary?.trainingLoad ?? 0),
    rpe: primary?.rpe ?? secondary?.rpe ?? null,
  }
}

function resolveOutcomes(
  planned: NormalizedPlannedSession[],
  matches: Record<string, MatchRow>,
  workoutIndex: WorkoutIndex,
  args: {
    manualLogsByKey: Record<string, ManualLogInput>
    tasksBySession: Record<string, TaskRow[]>
  },
): OutcomeRow[] {
  const outcomes = planned.map((session): OutcomeRow => {
    const match = matches[session.sessionKey] ?? null
    const manualLog = args.manualLogsByKey[session.sessionKey] ?? null
    const manualLocked = hasManualOverride(manualLog)
    const openTasks = (args.tasksBySession[session.sessionKey] ?? []).filter(
      (t) => t.status === 'open',
    )
    const needsReview = openTasks.some((t) => t.type === 'review_match')
    const needsInput = openTasks.some(
      (t) => t.type === 'missing_rpe' || t.type === 'confirm_skip',
    )

    if (manualLocked && manualLog) {
      const distanceKm =
        toNumber(manualLog.actualDistanceKm) ??
        (toNumber(manualLog.actualDistanceM) !== null
          ? (toNumber(manualLog.actualDistanceM) as number) / 1000
          : null)
      const metrics = {
        durationMin: toNumber(manualLog.actualDurationMin),
        distanceKm,
      }
      const adherence = deriveAdherence(session, metrics, {
        completed: manualLog.completed ? 1 : 0,
        skipped: manualLog.skipped ? 1 : 0,
        matchConfidence: match?.confidence ?? null,
      })
      return {
        sessionId: session.sessionId,
        sessionKey: session.sessionKey,
        weekNumber: session.weekNumber,
        sessionDate: session.sessionDate,
        sessionType: session.sessionType,
        plannedDurationMin: session.plannedDurationMin,
        plannedDistanceKm: session.plannedDistanceKm,
        completed: manualLog.completed ? 1 : 0,
        skipped: manualLog.skipped ? 1 : 0,
        actualDurationMin: toNumber(manualLog.actualDurationMin),
        actualDistanceKm: distanceKm,
        actualDistanceM: distanceKm !== null ? Math.round(distanceKm * 1000) : null,
        actualAvgHr: toNumber(manualLog.actualAvgHr),
        actualAvgPower: toNumber(manualLog.actualAvgPower),
        actualNpPower: toNumber(manualLog.actualNpPower),
        actualTss: toNumber(manualLog.actualTss),
        rpe: normalizeRpeValue(manualLog.rpe),
        notes: String(manualLog.notes ?? '').trim() || null,
        resolutionSource: 'manual',
        matchedWorkoutId: match?.primaryWorkoutId ?? null,
        secondaryWorkoutId: match?.secondaryWorkoutId ?? null,
        matchConfidence: match?.confidence ?? null,
        adherenceScore: adherence.adherenceScore,
        adherenceStatus: adherence.adherenceStatus,
        needsReview,
        needsInput,
        matchStatus: match?.status ?? 'manual_locked',
      }
    }

    if (match?.status === 'matched_auto') {
      const primary = match.primaryWorkoutId ? workoutIndex.byId[match.primaryWorkoutId] ?? null : null
      const secondary = match.secondaryWorkoutId
        ? workoutIndex.byId[match.secondaryWorkoutId] ?? null
        : null
      const metrics = secondary
        ? deriveCompositeMetrics(primary, secondary)
        : {
            durationMin: primary?.durationMin ?? null,
            distanceKm: primary?.distanceKm ?? null,
            avgHr: primary?.avgHr ?? null,
            avgPower: primary?.avgPower ?? null,
            trainingLoad: primary?.trainingLoad ?? null,
            rpe: primary?.rpe ?? null,
          }
      const adherence = deriveAdherence(
        session,
        { durationMin: metrics.durationMin, distanceKm: metrics.distanceKm },
        { completed: 1, skipped: 0, matchConfidence: match.confidence },
      )
      const reviewed = match.reasonCodes.includes('accepted_review')
      return {
        sessionId: session.sessionId,
        sessionKey: session.sessionKey,
        weekNumber: session.weekNumber,
        sessionDate: session.sessionDate,
        sessionType: session.sessionType,
        plannedDurationMin: session.plannedDurationMin,
        plannedDistanceKm: session.plannedDistanceKm,
        completed: 1,
        skipped: 0,
        actualDurationMin: metrics.durationMin !== null ? Math.round(metrics.durationMin) : null,
        actualDistanceKm:
          metrics.distanceKm !== null ? Math.round(metrics.distanceKm * 100) / 100 : null,
        actualDistanceM: metrics.distanceKm !== null ? Math.round(metrics.distanceKm * 1000) : null,
        actualAvgHr: metrics.avgHr !== null ? Math.round(metrics.avgHr) : null,
        actualAvgPower: metrics.avgPower !== null ? Math.round(metrics.avgPower) : null,
        actualNpPower: null,
        actualTss: metrics.trainingLoad !== null ? Math.round(metrics.trainingLoad) : null,
        rpe: normalizeRpeValue(manualLog?.rpe) ?? normalizeRpeValue(metrics.rpe),
        notes: String(manualLog?.notes ?? '').trim() || null,
        resolutionSource: reviewed ? 'intervals_reviewed' : 'intervals_auto',
        matchedWorkoutId: match.primaryWorkoutId,
        secondaryWorkoutId: match.secondaryWorkoutId,
        matchConfidence: match.confidence,
        adherenceScore: adherence.adherenceScore,
        adherenceStatus: adherence.adherenceStatus,
        needsReview,
        needsInput,
        matchStatus: match.status,
      }
    }

    return {
      sessionId: session.sessionId,
      sessionKey: session.sessionKey,
      weekNumber: session.weekNumber,
      sessionDate: session.sessionDate,
      sessionType: session.sessionType,
      plannedDurationMin: session.plannedDurationMin,
      plannedDistanceKm: session.plannedDistanceKm,
      completed: 0,
      skipped: manualLog?.skipped ? 1 : 0,
      actualDurationMin: null,
      actualDistanceKm: null,
      actualDistanceM: null,
      actualAvgHr: null,
      actualAvgPower: null,
      actualNpPower: null,
      actualTss: null,
      rpe: normalizeRpeValue(manualLog?.rpe),
      notes: String(manualLog?.notes ?? '').trim() || null,
      resolutionSource: 'unresolved',
      matchedWorkoutId: null,
      secondaryWorkoutId: null,
      matchConfidence: match?.confidence ?? null,
      adherenceScore: null,
      adherenceStatus: manualLog?.skipped ? 'skipped' : 'incomplete',
      needsReview,
      needsInput,
      matchStatus: match?.status ?? 'unmatched',
    }
  })

  outcomes.sort((a, b) => {
    if (a.weekNumber !== b.weekNumber) return a.weekNumber - b.weekNumber
    const ds = a.sessionDate.localeCompare(b.sessionDate)
    if (ds !== 0) return ds
    return a.sessionId.localeCompare(b.sessionId)
  })
  return outcomes
}

function groupTasksBySession(tasks: Record<string, TaskRow>): Record<string, TaskRow[]> {
  const grouped: Record<string, TaskRow[]> = {}
  for (const task of Object.values(tasks)) {
    const key = task.sessionKey
    if (!key) continue
    ;(grouped[key] ??= []).push(task)
  }
  return grouped
}

/* ─────────────────────────── Entry point ───────────────────────── */

export function reconcilePlanSessions(input: ReconcileInput): ReconcileResult {
  const planned = buildEffectivePlannedSessions(input.plannedSessions)
  const workoutIndex = buildWorkoutCandidateIndex(input.workouts)

  const manualLogsByKey: Record<string, ManualLogInput> = {}
  for (const log of input.manualLogs ?? []) {
    manualLogsByKey[`${log.sessionKey}`] = log
  }

  const existingMatches = input.existingMatches ?? {}
  const existingTasks = input.existingTasks ?? {}
  const autoThreshold = input.autoThreshold ?? THRESHOLDS.auto
  const reviewThreshold = input.reviewThreshold ?? THRESHOLDS.review
  const todayIso = normalizeIsoDate(input.todayIso ?? new Date().toISOString().slice(0, 10)) ?? ''

  const { matches, summary: baseSummary } = assignMatches(planned, workoutIndex, {
    manualLogsByKey,
    existingMatches,
    autoThreshold,
    reviewThreshold,
  })

  const tasks = buildTasks(planned, matches, workoutIndex, {
    manualLogsByKey,
    existingTasks,
    todayIso,
  })

  const tasksBySession = groupTasksBySession(tasks)
  const outcomes = resolveOutcomes(planned, matches, workoutIndex, {
    manualLogsByKey,
    tasksBySession,
  })

  const needsInput = Object.values(tasks).filter(
    (t) => t.status === 'open' && t.type !== 'review_match',
  ).length
  const openTasks = Object.values(tasks).filter((t) => t.status === 'open').length

  return {
    algorithmVersion: RECONCILIATION_ALGORITHM_VERSION,
    plannedSessions: planned,
    workoutIndex,
    matches,
    tasks,
    outcomes,
    summary: {
      ...baseSummary,
      needsInput,
      openTasks,
      totalTasks: Object.keys(tasks).length,
      totalOutcomes: outcomes.length,
    },
  }
}

/* ─────────────────────────── Adapters ───────────────────────── */

/**
 * Convert an `Activity` (intervals.icu normalized payload) to the reconciler's
 * minimal workout shape.
 */
export function activityToWorkoutInput(a: Activity): WorkoutInput {
  return {
    id: a.externalId,
    type: a.sport,
    title: a.title,
    date: a.date,
    startTime: a.startTime,
    durationMin: a.durationSec !== null ? a.durationSec / 60 : null,
    distanceKm: a.distanceM !== null ? a.distanceM / 1000 : null,
    avgHr: a.avgHr,
    avgPower: a.avgPower,
    trainingLoad: a.trainingLoad,
    rpe: a.perceivedExertion,
  }
}
