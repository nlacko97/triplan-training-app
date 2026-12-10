import { and, asc, eq, gte, inArray, isNull, lte } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import type { ActivityWorkoutLinkRow } from '../../db/schema'
import { userLiveWorkouts } from '../../utils/workouts'
import { mergePlanSessions } from '../../utils/plan-merge'
import { resolveActivePlanId } from '../../utils/plan'
import { getEvent, type IntervalsIcuCredentials } from '../sync/intervalsIcu'
import {
  buildDescription,
  loadEffectiveSession,
  pushExternalId,
  workoutSportFor,
} from '../sync/workoutPush'
import { findLibraryWorkout, libraryExternalId } from './library'
import { getWorkoutSettings } from './settings'
import { parseWorkout } from '~~/shared/workout/parse'
import { resolveWorkout } from '~~/shared/workout/resolve'
import { defaultPaceUnit } from '~~/shared/workout/format'
import type { PlanSessionType, SessionTarget } from '~~/shared/schemas/plan'
import type {
  ActivityLinkInput,
  ApiActivityLink,
  ApiLinkCandidate,
  ApiLinkedPlanned,
  ApiPlannedActivity,
} from '~~/shared/schemas/workouts'
import type { WorkoutSport } from '~~/shared/workout/types'

/**
 * Activity ↔ planned workout links.
 *
 * Evidence (checked against real rows): when an activity is completed from a
 * calendar workout, intervals.icu stamps it with `paired_event_id` — the id of
 * that event. Events carry no reverse pointer, but they do carry the
 * `external_id` we pushed (`triplan-lib-3-2026-10-15`), so event id → our
 * push → library workout / plan session. Everything else is a fallback.
 */

type LinkRow = ActivityWorkoutLinkRow

/** Sports whose planned workouts can be linked to an activity's laps. */
type LinkSport = Exclude<WorkoutSport, 'swim'>

/** A planned workout, before it is attached to an activity. */
export type PlannedDraft = {
  plannedExternalId: string
  intervalsEventId: number | null
  plannedDate: string | null
  sport: LinkSport
  title: string
  workoutText: string
  libraryWorkoutId: number | null
  planId: number | null
  weekNumber: number | null
  sessionKey: string | null
}

const LIB_RE = /^triplan-lib-(\d+)-(\d{4}-\d{2}-\d{2})$/
const PLAN_RE = /^triplan-(\d+)-w(\d+)-(.+)$/

export function parsePlannedExternalId(
  id: string,
):
  | { kind: 'library'; workoutId: number; date: string }
  | { kind: 'plan'; planId: number; weekNumber: number; sessionKey: string }
  | null {
  const lib = LIB_RE.exec(id)
  if (lib) return { kind: 'library', workoutId: Number(lib[1]), date: lib[2]! }
  const plan = PLAN_RE.exec(id)
  if (plan) return { kind: 'plan', planId: Number(plan[1]), weekNumber: Number(plan[2]), sessionKey: plan[3]! }
  return null
}

/** intervals event `type` → builder sport. */
export function sportFromEventType(type: unknown): LinkSport | null {
  if (typeof type !== 'string') return null
  if (/run/i.test(type)) return 'run'
  if (/ride|bike|cycl/i.test(type)) return 'bike'
  return null
}

function toApiLink(row: LinkRow, planSessionId: number | null = null): ApiActivityLink {
  return {
    source: row.source,
    plannedExternalId: row.plannedExternalId,
    title: row.title,
    sport: row.sport,
    plannedDate: row.plannedDate,
    intervalsEventId: row.intervalsEventId,
    libraryWorkoutId: row.libraryWorkoutId,
    planSessionId,
  }
}

/* ───────────────────────── building drafts ───────────────────────── */

/** A planned workout from an intervals calendar event (the truth of what was sent to the watch). */
export async function draftFromEvent(creds: IntervalsIcuCredentials, eventId: number): Promise<PlannedDraft | null> {
  let ev: Record<string, unknown>
  try {
    ev = await getEvent(creds, eventId)
  } catch {
    return null
  }
  const sport = sportFromEventType(ev.type)
  const text = typeof ev.description === 'string' ? ev.description : ''
  if (!sport || !text.trim() || (ev.category && ev.category !== 'WORKOUT')) return null
  const ext = typeof ev.external_id === 'string' && ev.external_id ? ev.external_id : `intervals-event-${eventId}`
  const parsed = parsePlannedExternalId(ext)
  return {
    plannedExternalId: ext,
    intervalsEventId: eventId,
    plannedDate: typeof ev.start_date_local === 'string' ? ev.start_date_local.slice(0, 10) : null,
    sport,
    title: typeof ev.name === 'string' && ev.name ? ev.name : 'Planned workout',
    workoutText: text,
    libraryWorkoutId: parsed?.kind === 'library' ? parsed.workoutId : null,
    planId: parsed?.kind === 'plan' ? parsed.planId : null,
    weekNumber: parsed?.kind === 'plan' ? parsed.weekNumber : null,
    sessionKey: parsed?.kind === 'plan' ? parsed.sessionKey : null,
  }
}

export async function draftFromLibrary(userId: string, workoutId: number, date: string | null): Promise<PlannedDraft | null> {
  const row = await findLibraryWorkout(userId, workoutId)
  if (!row) return null
  return {
    plannedExternalId: libraryExternalId(row.id, date ?? 'unscheduled'),
    intervalsEventId: null,
    plannedDate: date,
    sport: row.sport,
    title: row.name,
    workoutText: row.text,
    libraryWorkoutId: row.id,
    planId: null,
    weekNumber: null,
    sessionKey: null,
  }
}

export async function draftFromPlanSession(userId: string, sessionId: number): Promise<PlannedDraft | null> {
  const s = await loadEffectiveSession(userId, sessionId)
  if (!s) return null
  const sport = workoutSportFor(s.type)
  // Lap alignment is run/bike only: pool laps are lengths, not workout steps.
  if (!sport || sport === 'swim') return null
  const text = s.target?.workoutText?.trim() ? s.target.workoutText : buildDescription(s)
  return {
    plannedExternalId: pushExternalId(s.planId, s.weekNumber, s.sessionKey),
    intervalsEventId: null,
    plannedDate: s.scheduledDate,
    sport,
    title: s.title,
    workoutText: text,
    libraryWorkoutId: null,
    planId: s.planId,
    weekNumber: s.weekNumber,
    sessionKey: s.sessionKey,
  }
}

/** A push we recorded, resolved from our own tables (no network). */
async function draftFromPushLocal(userId: string, push: { externalId: string; intervalsEventId: number | null; eventDate: string }) {
  const parsed = parsePlannedExternalId(push.externalId)
  if (parsed?.kind === 'library') {
    const d = await draftFromLibrary(userId, parsed.workoutId, parsed.date)
    return d ? { ...d, plannedExternalId: push.externalId, intervalsEventId: push.intervalsEventId } : null
  }
  if (parsed?.kind === 'plan') {
    const db = useDb()
    const row = await db.query.planSessions.findFirst({
      where: and(
        eq(schema.planSessions.planId, parsed.planId),
        eq(schema.planSessions.weekNumber, parsed.weekNumber),
        eq(schema.planSessions.sessionKey, parsed.sessionKey),
      ),
    })
    if (!row) return null
    const d = await draftFromPlanSession(userId, row.id)
    return d ? { ...d, plannedExternalId: push.externalId, intervalsEventId: push.intervalsEventId } : null
  }
  return null
}

/* ───────────────────────── reading / writing links ───────────────────────── */

export async function findLink(userId: string, activityExternalId: string): Promise<LinkRow | undefined> {
  return useDb().query.activityWorkoutLinks.findFirst({
    where: and(
      eq(schema.activityWorkoutLinks.userId, userId),
      eq(schema.activityWorkoutLinks.activityExternalId, activityExternalId),
      isNull(schema.activityWorkoutLinks.deletedAt),
    ),
  })
}

async function planSessionIdFor(row: LinkRow): Promise<number | null> {
  if (row.planId == null || row.weekNumber == null || !row.sessionKey) return null
  const s = await useDb().query.planSessions.findFirst({
    columns: { id: true },
    where: and(
      eq(schema.planSessions.planId, row.planId),
      eq(schema.planSessions.weekNumber, row.weekNumber),
      eq(schema.planSessions.sessionKey, row.sessionKey),
    ),
  })
  return s?.id ?? null
}

export async function saveLink(
  userId: string,
  activityExternalId: string,
  draft: PlannedDraft,
  source: LinkRow['source'],
): Promise<LinkRow> {
  const values = {
    userId,
    activityExternalId,
    source,
    plannedExternalId: draft.plannedExternalId,
    intervalsEventId: draft.intervalsEventId,
    plannedDate: draft.plannedDate,
    sport: draft.sport,
    title: draft.title,
    workoutText: draft.workoutText,
    libraryWorkoutId: draft.libraryWorkoutId,
    planId: draft.planId,
    weekNumber: draft.weekNumber,
    sessionKey: draft.sessionKey,
    createdAt: new Date(),
    deletedAt: null,
    deletedReason: null,
  }
  const [row] = await useDb()
    .insert(schema.activityWorkoutLinks)
    .values(values)
    .onConflictDoUpdate({
      target: [schema.activityWorkoutLinks.userId, schema.activityWorkoutLinks.activityExternalId],
      set: values,
    })
    .returning()
  return row!
}

/** Tombstone. A user unlink is remembered so auto-linking never brings it back. */
export async function unlinkActivity(userId: string, activityExternalId: string): Promise<boolean> {
  const res = await useDb()
    .update(schema.activityWorkoutLinks)
    .set({ deletedAt: new Date(), deletedReason: 'user' })
    .where(
      and(
        eq(schema.activityWorkoutLinks.userId, userId),
        eq(schema.activityWorkoutLinks.activityExternalId, activityExternalId),
        isNull(schema.activityWorkoutLinks.deletedAt),
      ),
    )
    .returning({ id: schema.activityWorkoutLinks.id })
  return res.length > 0
}

/** The linked workout, parsed and resolved against the athlete's current thresholds. */
/**
 * A link keeps a copy of the workout text from when it was made. If the plan
 * session it points at was edited afterwards (e.g. rewritten to what was
 * actually ridden), the plan session wins: it is the source of truth, and the
 * athlete edited it so plan and actual line up. The copy is refreshed in place.
 */
async function refreshFromPlan(userId: string, row: LinkRow, planSessionId: number | null): Promise<LinkRow> {
  if (planSessionId == null) return row
  const s = await loadEffectiveSession(userId, planSessionId)
  // Only structured text replaces the copy; a free-text description can't be aligned.
  const text = s?.target?.workoutText?.trim()
  if (!s || !text || workoutSportFor(s.type) !== row.sport) return row
  if (text === row.workoutText.trim() && s.title === row.title) return row
  const [updated] = await useDb()
    .update(schema.activityWorkoutLinks)
    .set({ workoutText: s.target.workoutText!, title: s.title })
    .where(eq(schema.activityWorkoutLinks.id, row.id))
    .returning()
  return updated ?? row
}

export async function loadLinkedPlanned(userId: string, activityExternalId: string): Promise<ApiLinkedPlanned | null> {
  const found = await findLink(userId, activityExternalId)
  if (!found) return null
  const planSessionId = await planSessionIdFor(found)
  const row = await refreshFromPlan(userId, found, planSessionId)
  const { settings, zoneCounts } = await getWorkoutSettings(userId)
  const parsed = parseWorkout(row.workoutText, { sport: row.sport, zoneCounts: zoneCounts[row.sport] })
  const sport = settings[row.sport]
  const resolved = resolveWorkout(parsed.doc, row.sport, sport)
  return {
    link: toApiLink(row, planSessionId),
    text: row.workoutText,
    timeline: resolved.timeline,
    totals: resolved.totals,
    missing: resolved.missing,
    paceUnit: defaultPaceUnit(sport.paceUnits),
    thresholds: { power: sport.ftp ?? null, hr: sport.lthr ?? null, pace: sport.thresholdPace ?? null },
  }
}

/** Which activity fulfilled a planned item (by its push external id). */
export async function activityForPlanned(userId: string, plannedExternalId: string): Promise<ApiPlannedActivity | null> {
  const db = useDb()
  const link = await db.query.activityWorkoutLinks.findFirst({
    where: and(
      eq(schema.activityWorkoutLinks.userId, userId),
      eq(schema.activityWorkoutLinks.plannedExternalId, plannedExternalId),
      isNull(schema.activityWorkoutLinks.deletedAt),
    ),
  })
  if (!link) return null
  const act = await db.query.intervalsIcuWorkouts.findFirst({
    columns: { externalId: true, workoutDate: true, payload: true },
    where: and(userLiveWorkouts(userId), eq(schema.intervalsIcuWorkouts.externalId, link.activityExternalId)),
  })
  if (!act) return null
  const title = (act.payload as { title?: string }).title ?? 'Activity'
  return { externalId: act.externalId, title, date: act.workoutDate ?? '', source: link.source }
}

/* ───────────────────────── manual picker ───────────────────────── */

/** What the athlete can attach to an activity: that day's calendar pushes and plan sessions, plus the library. */
export async function listCandidates(userId: string, date: string | null): Promise<ApiLinkCandidate[]> {
  const db = useDb()
  const out: ApiLinkCandidate[] = []
  const seen = new Set<string>()

  if (date) {
    const pushes = await db.query.workoutPushes.findMany({
      where: and(eq(schema.workoutPushes.userId, userId), eq(schema.workoutPushes.eventDate, date)),
    })
    for (const p of pushes) {
      const d = await draftFromPushLocal(userId, p)
      if (!d) continue
      seen.add(d.plannedExternalId)
      out.push({
        key: `push:${p.externalId}`,
        group: 'calendar',
        title: d.title,
        sub: `On your intervals.icu calendar · ${d.sport}`,
        sport: d.sport,
        input: { kind: 'push', externalId: p.externalId },
      })
    }

    const planId = await resolveActivePlanId(userId)
    if (planId) {
      const [rows, overrides, moves] = await Promise.all([
        db.query.planSessions.findMany({ where: eq(schema.planSessions.planId, planId) }),
        db.query.customWorkouts.findMany({ where: eq(schema.customWorkouts.planId, planId) }),
        db.query.sessionScheduleOverrides.findMany({ where: eq(schema.sessionScheduleOverrides.planId, planId) }),
      ])
      for (const s of mergePlanSessions(rows, overrides, moves)) {
        if (s.scheduledDate !== date) continue
        const sport = workoutSportFor(s.type as PlanSessionType)
        if (!sport || sport === 'swim') continue
        const ext = pushExternalId(planId, s.weekNumber, s.sessionKey)
        if (seen.has(ext)) continue
        const t = s.target as SessionTarget
        out.push({
          key: `plan:${s.id}`,
          group: 'plan',
          title: s.title,
          sub: `Plan · week ${s.weekNumber}${t?.workoutText ? '' : ' · AI session'}`,
          sport,
          input: { kind: 'plan', sessionId: s.id },
        })
      }
    }
  }

  const lib = await db.query.workoutLibrary.findMany({
    where: eq(schema.workoutLibrary.userId, userId),
    orderBy: [asc(schema.workoutLibrary.name)],
  })
  for (const w of lib) {
    out.push({
      key: `lib:${w.id}`,
      group: 'library',
      title: w.name,
      sub: `Library · ${w.sport}`,
      sport: w.sport,
      input: { kind: 'library', workoutId: w.id },
    })
  }
  return out
}

export async function draftFromInput(userId: string, input: ActivityLinkInput, activityDate: string | null): Promise<PlannedDraft | null> {
  if (input.kind === 'plan') return draftFromPlanSession(userId, input.sessionId)
  if (input.kind === 'library') return draftFromLibrary(userId, input.workoutId, activityDate)
  const push = await useDb().query.workoutPushes.findFirst({
    where: and(eq(schema.workoutPushes.userId, userId), eq(schema.workoutPushes.externalId, input.externalId)),
  })
  if (!push) return null
  return draftFromPushLocal(userId, push)
}

/* ───────────────────────── automatic linking ───────────────────────── */

export type AutoLinkResult = { examined: number; paired: number; matched: number }

const MAX_EVENT_FETCHES = 60

/**
 * Link activities (run/bike) in [since, ∞) that have no link row yet.
 *  1. intervals' own pairing: `raw.paired_event_id` → the event (read-only GET).
 *  2. Fallback: a pushed workout on the same local day, same sport, with a
 *     duration within 0.6–1.6× of what was done, closest wins. Each pushed
 *     workout is matched to one activity only.
 * Tombstoned links (user unlinked) are never re-created. Never writes to
 * intervals.icu.
 */
export async function autoLinkActivities(
  userId: string,
  creds: IntervalsIcuCredentials,
  opts: { since: string; until?: string },
): Promise<AutoLinkResult> {
  const db = useDb()
  const W = schema.intervalsIcuWorkouts
  const rows = await db.query.intervalsIcuWorkouts.findMany({
    where: and(
      userLiveWorkouts(userId),
      gte(W.workoutDate, opts.since),
      opts.until ? lte(W.workoutDate, opts.until) : undefined,
      inArray(W.sportType, ['run', 'bike']),
    ),
    columns: { externalId: true, workoutDate: true, sportType: true, payload: true, raw: true },
    orderBy: [asc(W.workoutDate)],
  })
  const result: AutoLinkResult = { examined: 0, paired: 0, matched: 0 }
  if (!rows.length) return result

  const existing = await db.query.activityWorkoutLinks.findMany({
    where: and(
      eq(schema.activityWorkoutLinks.userId, userId),
      inArray(schema.activityWorkoutLinks.activityExternalId, rows.map((r) => r.externalId)),
    ),
    columns: { activityExternalId: true },
  })
  const linked = new Set(existing.map((e) => e.activityExternalId))
  const todo = rows.filter((r) => !linked.has(r.externalId))
  if (!todo.length) return result

  const takenPlanned = new Set(
    (
      await db.query.activityWorkoutLinks.findMany({
        where: and(eq(schema.activityWorkoutLinks.userId, userId), isNull(schema.activityWorkoutLinks.deletedAt)),
        columns: { plannedExternalId: true },
      })
    ).map((l) => l.plannedExternalId),
  )
  const pushes = await db.query.workoutPushes.findMany({
    where: and(eq(schema.workoutPushes.userId, userId), gte(schema.workoutPushes.eventDate, opts.since)),
  })

  let fetches = 0
  for (const r of todo) {
    result.examined++
    const raw = (r.raw ?? {}) as Record<string, unknown>
    const payload = r.payload as { movingTimeSec?: number | null; durationSec?: number | null }
    const pairedId = typeof raw.paired_event_id === 'number' ? raw.paired_event_id : null

    // 1 · intervals' own pairing.
    if (pairedId != null) {
      let draft: PlannedDraft | null = null
      if (fetches < MAX_EVENT_FETCHES) {
        fetches++
        draft = await draftFromEvent(creds, pairedId)
      }
      if (!draft) {
        const push = pushes.find((p) => p.intervalsEventId === pairedId)
        if (push) draft = await draftFromPushLocal(userId, push)
      }
      if (draft && draft.sport === r.sportType) {
        await saveLink(userId, r.externalId, draft, 'paired')
        takenPlanned.add(draft.plannedExternalId)
        result.paired++
        continue
      }
    }

    // 2 · same day + sport + duration.
    const doneSec = payload.movingTimeSec ?? payload.durationSec ?? 0
    if (!r.workoutDate || doneSec <= 0) continue
    let best: { draft: PlannedDraft; score: number } | null = null
    for (const p of pushes) {
      if (p.eventDate !== r.workoutDate || takenPlanned.has(p.externalId)) continue
      let draft: PlannedDraft | null = await draftFromPushLocal(userId, p)
      if (!draft && p.intervalsEventId != null && fetches < MAX_EVENT_FETCHES) {
        fetches++
        draft = await draftFromEvent(creds, p.intervalsEventId)
      }
      if (!draft || draft.sport !== r.sportType) continue
      const plannedSec = p.intervalsMovingTime ?? (await plannedDurationSec(userId, draft))
      if (!plannedSec) continue
      const ratio = doneSec / plannedSec
      if (ratio < 0.6 || ratio > 1.6) continue
      const score = Math.abs(Math.log(ratio))
      if (!best || score < best.score) best = { draft, score }
    }
    if (best) {
      await saveLink(userId, r.externalId, best.draft, 'matched')
      takenPlanned.add(best.draft.plannedExternalId)
      result.matched++
    }
  }
  return result
}

async function plannedDurationSec(userId: string, draft: PlannedDraft): Promise<number | null> {
  try {
    const { settings, zoneCounts } = await getWorkoutSettings(userId)
    const parsed = parseWorkout(draft.workoutText, { sport: draft.sport, zoneCounts: zoneCounts[draft.sport] })
    const total = resolveWorkout(parsed.doc, draft.sport, settings[draft.sport]).totals.duration
    return total > 0 ? total : null
  } catch {
    return null
  }
}
