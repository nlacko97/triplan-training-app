import { and, desc, eq, gte, inArray, isNull, like } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { loadAthleteTimezone } from '../../utils/athlete-tz'
import { addDaysIso, localDateIso } from '../../utils/date-tz'
import { mergePlanSessions } from '../../utils/plan-merge'
import { userLiveWorkouts } from '../../utils/workouts'
import { getReadinessToday } from '../adjust/service'
import { buildIntervalsEvent, eventContentHash, pushExternalId, type PushableSession } from '../sync/workoutPush'
import type { PlanSessionType, SessionTarget } from '~~/shared/schemas/plan'
import type { DebriefHeadline } from '~~/shared/schemas/debrief'
import { getNotificationPrefs, notify, type NotificationKind, type NotifyResult, type Prefs } from './send'
import {
  feelPushText,
  inQuietHours,
  localMinutesOf,
  readinessDropDue,
  readinessDropText,
  thresholdPushText,
  watchCheckDue,
  watchCheckText,
  type PushText,
  type ThresholdMetric,
  type WatchProblem,
} from './rules'

/**
 * Push-only nudges (notifications v2, docs/plans/notifications-v2.md). One
 * sweep, `notify:nudges` every 15 minutes, over athletes with at least one
 * subscribed device. Each nudge is a candidate with a dedupe key; `notify()`
 * applies the switch, quiet hours (not claimed, retried next pass) and the
 * daily cap. Candidates carry their own freshness window, so a held nudge
 * that goes stale overnight simply stops being a candidate.
 *
 *  - feel_prompt: a debrief turned ready, no RPE/note yet, within 12 h.
 *  - threshold_change: a new pending threshold suggestion (≤ 3 days old).
 *  - watch_check: 19:00–22:00, tomorrow's structured session isn't on the
 *    watch, changed since it was sent, or intervals parsed it differently.
 *  - readiness_drop: the morning brief said green, then a later wellness sync
 *    turned today amber/red (before 15:00).
 */

export type Candidate = {
  kind: NotificationKind
  dedupeKey: string
  href: string
  text: PushText
  tag?: string
}

const FEEL_FRESH_MS = 12 * 3600_000
const THRESHOLD_FRESH_DAYS = 3
/** Only athletes who send workouts to the watch get the evening check. */
const WATCH_ACTIVE_DAYS = 45

async function feelCandidates(userId: string, today: string, now: Date): Promise<Candidate[]> {
  const D = schema.activityDebriefs
  const rows = await useDb()
    .select()
    .from(D)
    .where(
      and(
        eq(D.userId, userId),
        eq(D.status, 'ready'),
        isNull(D.feelRpe),
        isNull(D.feelNote),
        isNull(D.dismissedAt),
        gte(D.activityDate, addDaysIso(today, -1)),
        gte(D.updatedAt, new Date(now.getTime() - FEEL_FRESH_MS)),
      ),
    )
    .orderBy(desc(D.updatedAt))
    .limit(3)
  if (!rows.length) return []
  const W = schema.intervalsIcuWorkouts
  const acts = await useDb()
    .select({ externalId: W.externalId, payload: W.payload })
    .from(W)
    .where(and(userLiveWorkouts(userId), inArray(W.externalId, rows.map((r) => r.externalId))))
  const titleOf = new Map(acts.map((a) => [a.externalId, typeof a.payload.title === 'string' ? a.payload.title : null]))
  return rows
    .filter((r) => titleOf.has(r.externalId))
    .map((r) => {
      const headline = (r.facts as { headline?: DebriefHeadline } | null)?.headline
      return {
        kind: 'feel_prompt' as const,
        dedupeKey: `debrief:${r.externalId}`,
        href: `/activities/${r.externalId}#feel`,
        text: feelPushText(r.sport, headline?.numbers ?? null, titleOf.get(r.externalId) ?? null),
        tag: `feel:${r.externalId}`,
      }
    })
}

async function thresholdCandidates(userId: string, now: Date): Promise<Candidate[]> {
  const T = schema.thresholdSuggestions
  const rows = await useDb()
    .select()
    .from(T)
    .where(and(eq(T.userId, userId), eq(T.status, 'pending'), gte(T.createdAt, new Date(now.getTime() - THRESHOLD_FRESH_DAYS * 86_400_000))))
  return rows.map((r) => ({
    kind: 'threshold_change' as const,
    dedupeKey: `threshold:${r.metric}:${r.id}`,
    href: '/',
    text: thresholdPushText(r.metric as ThresholdMetric, r.proposedValue, r.currentValue),
    tag: `threshold:${r.metric}`,
  }))
}

/**
 * Tomorrow's structured sessions vs what the watch has. "Not sent" only counts
 * for session types the athlete has pushed in this plan before, so someone who
 * never sends swims isn't told about them every evening.
 */
export async function watchProblems(userId: string, tomorrow: string): Promise<WatchProblem[]> {
  const db = useDb()
  const cfg = await db.query.intervalsIcuConfig.findFirst({ where: eq(schema.intervalsIcuConfig.userId, userId) })
  if (!cfg?.connected || !cfg.athleteId || !cfg.apiKeyEncrypted) return []
  const plan = await db.query.trainingPlans.findFirst({
    where: and(eq(schema.trainingPlans.userId, userId), eq(schema.trainingPlans.status, 'active')),
    columns: { id: true },
  })
  if (!plan) return []
  const pushes = await db
    .select()
    .from(schema.workoutPushes)
    .where(and(eq(schema.workoutPushes.userId, userId), like(schema.workoutPushes.externalId, `triplan-${plan.id}-%`)))
  const cutoff = Date.now() - WATCH_ACTIVE_DAYS * 86_400_000
  if (!pushes.some((p) => p.pushedAt.getTime() >= cutoff)) return []

  const [rows, overrides, moves] = await Promise.all([
    db.query.planSessions.findMany({ where: eq(schema.planSessions.planId, plan.id) }),
    db.query.customWorkouts.findMany({ where: eq(schema.customWorkouts.planId, plan.id) }),
    db.query.sessionScheduleOverrides.findMany({ where: eq(schema.sessionScheduleOverrides.planId, plan.id) }),
  ])
  const merged = mergePlanSessions(rows, overrides, moves)
  const byExt = new Map(pushes.map((p) => [p.externalId, p]))
  const pushedTypes = new Set(merged.filter((s) => byExt.has(pushExternalId(plan.id, s.weekNumber, s.sessionKey))).map((s) => s.type))

  const out: WatchProblem[] = []
  for (const s of merged) {
    if (s.scheduledDate !== tomorrow || s.type === 'rest') continue
    const target = s.target as SessionTarget
    if (typeof target.workoutText !== 'string' || !target.workoutText.trim()) continue
    const session: PushableSession = {
      type: s.type as PlanSessionType,
      title: s.title,
      description: s.description,
      durationMin: s.durationMin,
      target,
      scheduledDate: s.scheduledDate,
    }
    const externalId = pushExternalId(plan.id, s.weekNumber, s.sessionKey)
    let hash: string
    try {
      hash = eventContentHash(buildIntervalsEvent(session, { externalId }))
    } catch {
      continue // nothing pushable (e.g. a type intervals has no workout for)
    }
    const pushed = byExt.get(externalId)
    if (!pushed) {
      if (pushedTypes.has(s.type)) out.push({ title: s.title, issue: 'not_sent' })
    } else if (pushed.contentHash !== hash) out.push({ title: s.title, issue: 'changed' })
    else if (pushed.parseDiffs.length > 0) out.push({ title: s.title, issue: 'mismatch' })
  }
  return out
}

async function watchCandidates(userId: string, today: string): Promise<Candidate[]> {
  const tomorrow = addDaysIso(today, 1)
  const text = watchCheckText(await watchProblems(userId, tomorrow))
  return text ? [{ kind: 'watch_check', dedupeKey: `watch-check:${tomorrow}`, href: '/plan', text }] : []
}

async function readinessCandidates(userId: string, today: string): Promise<Candidate[]> {
  const db = useDb()
  const brief = await db.query.notificationLog.findFirst({
    where: and(eq(schema.notificationLog.userId, userId), eq(schema.notificationLog.dedupeKey, `morning-brief:${today}`)),
  })
  // Only when the brief told them "green" (or had no wellness yet) and wellness synced after it.
  const said = (brief?.payload as { readiness?: string | null } | undefined)?.readiness
  if (!brief || said === 'amber' || said === 'red') return []
  const wellness = await db.query.intervalsIcuWellness.findFirst({
    where: and(eq(schema.intervalsIcuWellness.userId, userId), eq(schema.intervalsIcuWellness.entryDate, today)),
    columns: { syncedAt: true },
  })
  if (!wellness || wellness.syncedAt <= brief.sentAt) return []
  const r = await getReadinessToday(userId)
  if (r.status === 'green' || r.state !== 'pending') return []
  if (!r.todaySessions.some((s) => !s.done)) return []
  const proposal = r.proposal.kind !== 'none' && r.proposal.policy.approved ? r.proposal.headline : null
  return [{ kind: 'readiness_drop', dedupeKey: `readiness:${today}`, href: '/', text: readinessDropText(r.status, r.whyLine, proposal) }]
}

/** Every candidate for one athlete right now (not yet sent). */
export async function nudgeCandidates(userId: string, now: Date, prefs: Prefs, tz: string): Promise<Candidate[]> {
  const today = localDateIso(now, tz)
  const minutes = localMinutesOf(now, tz)
  const out: Candidate[] = []
  const safe = async (label: string, fn: () => Promise<Candidate[]>) => {
    try {
      out.push(...(await fn()))
    } catch (err) {
      console.error(`[nudges] ${label} failed for`, userId, err)
    }
  }
  if (prefs.pushFeelPrompt) await safe('feel', () => feelCandidates(userId, today, now))
  if (prefs.pushThresholds) await safe('threshold', () => thresholdCandidates(userId, now))
  if (prefs.pushWatchCheck && watchCheckDue(minutes)) await safe('watch', () => watchCandidates(userId, today))
  if (prefs.pushReadiness && readinessDropDue(minutes)) await safe('readiness', () => readinessCandidates(userId, today))
  return out
}

export type NudgeOutcome = Candidate & { result: NotifyResult | 'dry_run' | 'already_sent' }

/** One athlete: find candidates and send the ones not already logged. */
export async function runNudgesForUser(userId: string, opts: { now?: Date; dryRun?: boolean; only?: NotificationKind } = {}): Promise<NudgeOutcome[]> {
  const now = opts.now ?? new Date()
  const tz = await loadAthleteTimezone(userId)
  if (!opts.dryRun && inQuietHours(localMinutesOf(now, tz))) return []
  const prefs = await getNotificationPrefs(userId)
  let candidates = await nudgeCandidates(userId, now, prefs, tz)
  if (opts.only) candidates = candidates.filter((c) => c.kind === opts.only)
  if (!candidates.length) return []

  const logged = await useDb()
    .select({ key: schema.notificationLog.dedupeKey })
    .from(schema.notificationLog)
    .where(and(eq(schema.notificationLog.userId, userId), inArray(schema.notificationLog.dedupeKey, candidates.map((c) => c.dedupeKey))))
  const done = new Set(logged.map((l) => l.key))

  const out: NudgeOutcome[] = []
  for (const c of candidates) {
    if (done.has(c.dedupeKey)) {
      out.push({ ...c, result: 'already_sent' })
      continue
    }
    if (opts.dryRun) {
      out.push({ ...c, result: 'dry_run' })
      continue
    }
    const result = await notify({
      userId,
      kind: c.kind,
      dedupeKey: c.dedupeKey,
      subject: c.text.title,
      text: c.text.body,
      href: c.href,
      push: c.text,
      tag: c.tag,
      now,
    })
    out.push({ ...c, result })
    if (result === 'capped') break
  }
  return out
}

/** Right after a debrief is written: ask how it felt without waiting for the sweep. Never throws. */
export async function nudgeAfterDebrief(userId: string): Promise<void> {
  try {
    const hasDevice = await useDb().query.pushSubscriptions.findFirst({
      where: eq(schema.pushSubscriptions.userId, userId),
      columns: { id: true },
    })
    if (hasDevice) await runNudgesForUser(userId, { only: 'feel_prompt' })
  } catch (err) {
    console.error('[nudges] after-debrief failed', userId, err)
  }
}

/** Scheduled pass over every athlete with a subscribed device. */
export async function runScheduledNudges(now = new Date()): Promise<{ users: number; sent: number; held: number; failed: number }> {
  const users = await useDb().selectDistinct({ userId: schema.pushSubscriptions.userId }).from(schema.pushSubscriptions)
  let sent = 0
  let held = 0
  let failed = 0
  for (const { userId } of users) {
    try {
      for (const o of await runNudgesForUser(userId, { now })) {
        if (o.result === 'sent') sent++
        else if (o.result === 'quiet' || o.result === 'capped') held++
        else if (o.result === 'failed') failed++
      }
    } catch (err) {
      failed++
      console.error('[notify:nudges] failed for user', userId, err)
    }
  }
  return { users: users.length, sent, held, failed }
}
