import { and, desc, eq, gte, lte, isNotNull } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { loadAthleteTimezone } from '../../utils/athlete-tz'
import { addDaysIso, localDateIso } from '../../utils/date-tz'
import { getNotificationPrefs, notify, type NotifyResult } from '../notifications/send'
import { listNotes } from '../notes/service'
import { runWeeklyReview, weekStartOf } from '../review/service'
import { fillWeek } from './weekFill'
import { loadAiDataPolicy } from '../consent/garminAi'
import { toApiDraft } from './weekCheck'
import {
  buildSundayContext,
  foldPendingEdits,
  splitOpenDrafts,
  type OpenWeekDraft,
  type SundayContext,
  type SundayInput,
} from './sundayContext'
import { buildSundayEmail, type EmailSession } from './sundayEmail'
import { planGenerationInputSchema } from '~~/shared/schemas/plan'
import type { ApiWeekDraft, WeekDraftSession, WeekDraftSummary } from '~~/shared/schemas/weekDraft'

/**
 * Sunday re-plan (docs/plans/sunday-replan.md). Every Sunday evening, local
 * time, for each athlete with an active plan: review the week that just ended,
 * draft next week from what actually happened, and email "next week is ready".
 * The draft sits in `plan_week_drafts` until the athlete accepts it on the Plan
 * page. Nothing here ever touches the plan itself.
 *
 * `./sundayContext` is the pure part (review → text for the fill model + "why"
 * lines); this file loads the data, calls `fillWeek` and sends the email.
 */

/** The window in which a Sunday run may happen, in athlete-local time. */
export const SUNDAY_FROM_HOUR = 18

function localWeekdayHour(tz: string, at: Date): { weekday: string | undefined; hour: number } {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, weekday: 'short', hour: '2-digit', hourCycle: 'h23' })
    .formatToParts(at)
  return {
    weekday: parts.find((p) => p.type === 'weekday')?.value,
    hour: Number(parts.find((p) => p.type === 'hour')?.value),
  }
}

/** Is `at` a Sunday between 18:00 and 23:59 in `tz`? */
export function inSundayWindow(tz: string, at: Date = new Date()): boolean {
  const { weekday, hour } = localWeekdayHour(tz, at)
  return weekday === 'Sun' && hour >= SUNDAY_FROM_HOUR
}

/** The hourly task's last chance this Sunday (23:xx local): after it the window closes. */
export function lastSundayAttempt(tz: string, at: Date = new Date()): boolean {
  return localWeekdayHour(tz, at).hour >= 23
}

/** Which Sunday this run is about: today when it is Sunday, else the coming one (--force-time on a weekday). */
export function sundayOf(today: string): string {
  const dow = new Date(`${today}T00:00:00Z`).getUTCDay() // 0 = Sunday
  return addDaysIso(today, dow === 0 ? 0 : 7 - dow)
}

export type SundayStatus =
  | 'drafted'
  | 'draft_waiting'
  | 'review_only'
  | 'skipped_time'
  | 'skipped_opted_out'
  | 'skipped_no_plan'
  | 'skipped_plan_over'
  | 'dry_run'

export type SundayResult = {
  userId: string
  status: SundayStatus
  planId?: number
  reviewWeek?: number
  nextWeek?: number
  draftId?: number
  email?: NotifyResult | 'not_sent'
  context?: SundayContext
}

export type SundayOpts = {
  /** Ignore the Sunday 18:00 window (CLI). */
  forceTime?: boolean
  /** Build the context and why lines, call nothing that costs money or writes. */
  dryRun?: boolean
  /** Draft but do not email. */
  noEmail?: boolean
  /** Testing: draft this plan week (and review `reviewWeek`, default one before) instead of tomorrow's. */
  nextWeek?: number
  reviewWeek?: number
  now?: Date
}

/** Everything the pure builder needs, read from the DB. */
export async function loadSundayInput(args: {
  userId: string
  planId: number
  reviewWeek: number
  nextWeek: number
  nextWeekStart: string
  reviewWeekStart: string
  asOf: string
  persist: boolean
}): Promise<SundayInput> {
  const { userId, reviewWeek, nextWeek, nextWeekStart } = args
  const db = useDb()
  const nextWeekEnd = addDaysIso(nextWeekStart, 6)
  const reviewWeekEnd = addDaysIso(args.reviewWeekStart, 6)

  const [dto, debriefRows, notes] = await Promise.all([
    runWeeklyReview(userId, reviewWeek, {
      source: args.persist ? 'scheduled' : 'on_demand',
      persist: args.persist,
      asOf: args.asOf,
    }).catch((err) => {
      console.error('[sunday-replan] review failed', userId, err)
      return null
    }),
    db.query.activityDebriefs.findMany({
      where: and(
        eq(schema.activityDebriefs.userId, userId),
        gte(schema.activityDebriefs.activityDate, args.reviewWeekStart),
        lte(schema.activityDebriefs.activityDate, reviewWeekEnd),
        isNotNull(schema.activityDebriefs.feelAt),
      ),
      orderBy: [desc(schema.activityDebriefs.activityDate)],
    }),
    listNotes(userId, args.asOf, { status: 'active' }),
  ])

  return {
    reviewWeek,
    nextWeek,
    nextWeekStart,
    nextWeekEnd,
    review: dto ? dto.metrics : null,
    debriefs: debriefRows.map((d) => ({
      date: d.activityDate,
      sport: d.sport,
      rpe: d.feelRpe,
      note: d.feelNote,
    })),
    // Notes that are still true during next week; `listNotes` marks the ones past their expiry.
    notes: notes
      .filter((n) => !n.expired && (n.expiresAt === null || n.expiresAt >= nextWeekStart))
      .filter((n) => n.effectiveDate === null || n.effectiveDate <= nextWeekEnd)
      // Only notes that change how next week should be trained.
      .filter((n) => n.kind === 'injury' || n.kind === 'constraint' || n.kind === 'preference')
      .filter((n) => n.expiresAt !== null) // a standing preference is already in the notebook the fill reads
      .map((n) => ({ kind: n.kind, title: n.title, body: n.body, expiresAt: n.expiresAt })),
  }
}

/**
 * Run the Sunday re-plan for one athlete. Safe to call repeatedly: a second
 * run in the same week finds the draft (or the dedupe key) and does nothing new.
 */
export async function runSundayReplanForUser(userId: string, opts: SundayOpts = {}): Promise<SundayResult> {
  const db = useDb()
  const now = opts.now ?? new Date()
  const tz = await loadAthleteTimezone(userId, db)
  if (!opts.forceTime && !inSundayWindow(tz, now)) return { userId, status: 'skipped_time' }

  const prefs = await getNotificationPrefs(userId)
  if (!prefs.sundayReplan) return { userId, status: 'skipped_opted_out' }

  const plan = await db.query.trainingPlans.findFirst({
    where: and(eq(schema.trainingPlans.userId, userId), eq(schema.trainingPlans.status, 'active')),
  })
  if (!plan) return { userId, status: 'skipped_no_plan' }

  const today = localDateIso(now, tz)
  const tomorrow = addDaysIso(sundayOf(today), 1)
  if (!opts.nextWeek && tomorrow < plan.startDate) return { userId, status: 'skipped_no_plan', planId: plan.id }
  const rawDays = Math.floor((Date.parse(`${tomorrow}T00:00:00Z`) - Date.parse(`${plan.startDate}T00:00:00Z`)) / 86_400_000)
  const nextWeek = opts.nextWeek ?? Math.floor(rawDays / 7) + 1
  if (nextWeek > plan.weeksCount) return { userId, status: 'skipped_plan_over', planId: plan.id, nextWeek }
  const reviewWeek = opts.reviewWeek ?? nextWeek - 1
  if (reviewWeek < 1) return { userId, status: 'skipped_no_plan', planId: plan.id, nextWeek }

  const nextWeekStart = weekStartOf(plan.startDate, nextWeek)
  const reviewWeekStart = weekStartOf(plan.startDate, reviewWeek)
  const reviewWeekEnd = addDaysIso(reviewWeekStart, 6)
  const base = { userId, planId: plan.id, reviewWeek, nextWeek }
  // Review "as of" the day after the week ends (a real Sunday run); a run before that (--force-time
  // mid-week) only counts what was due before today.
  const asOf = today >= reviewWeekEnd ? addDaysIso(reviewWeekEnd, 1) : addDaysIso(today, -1)

  const input = await loadSundayInput({
    userId,
    planId: plan.id,
    reviewWeek,
    nextWeek,
    nextWeekStart,
    reviewWeekStart,
    asOf,
    persist: !opts.dryRun && !opts.forceTime,
  })
  const built = buildSundayContext(input)
  if (opts.dryRun) return { ...base, status: 'dry_run', context: built }

  // A whole-week draft that is already waiting (made by the athlete, Claude or an earlier run) is never
  // replaced. A session edit (draft_session_edit) is not a week: the week is still drafted, with the edit
  // folded into the fill's context, and the new draft supersedes it (saveDraft retires the week's open drafts).
  const open = await db.query.planWeekDrafts.findMany({
    where: and(
      eq(schema.planWeekDrafts.planId, plan.id),
      eq(schema.planWeekDrafts.weekNumber, nextWeek),
      eq(schema.planWeekDrafts.status, 'draft'),
    ),
    orderBy: [desc(schema.planWeekDrafts.createdAt)],
  })
  const split = splitOpenDrafts(open.map(openWeekDraft))
  const waiting = split.week ? open.find((o) => o.id === split.week!.id) : undefined

  // No AI draft without Garmin AI consent (Garmin-primary athletes): the review-only email still goes out.
  const fillable = (await loadAiDataPolicy(userId)).aiAvailable && (await canFill(plan, nextWeek))
  let draft: ApiWeekDraft | null = null
  let status: SundayStatus = 'review_only'
  if (waiting) {
    status = 'draft_waiting'
    draft = toApiDraft(waiting)
  } else if (fillable) {
    // A failed draft (model retired, OpenAI down) throws, so the next hourly run retries it. On the
    // last run of the evening the review email still goes out: on Dec 13 2026 a retired model 404'd
    // every hour and the athlete got nothing at all.
    try {
      const folded = foldPendingEdits(built, split.edits)
      const filled = await fillWeek({ userId, weekNumber: nextWeek, context: folded.context })
      draft = await markSundayDraft(filled, folded.why, reviewWeek)
      status = 'drafted'
    } catch (err) {
      if (opts.forceTime || !lastSundayAttempt(tz, now)) throw err
      console.error('[plan:sunday-replan] week fill failed on the last attempt, sending the review only', userId, err)
    }
  }

  let email: SundayResult['email'] = 'not_sent'
  if (!opts.noEmail) {
    // For a pending draft written by someone else the "why" lines are not about it, so say so plainly.
    const why = status === 'draft_waiting' && draft?.summary.trigger !== 'sunday' ? built.why : (draft?.summary.why ?? built.why)
    const mail = buildSundayEmail({
      weekStart: nextWeekStart,
      weekEnd: addDaysIso(nextWeekStart, 6),
      nextWeek,
      why,
      kind: status === 'drafted' ? 'draft' : status === 'draft_waiting' ? 'pending' : 'review',
      sessions: status === 'drafted' ? emailSessions(draft) : [],
    })
    email = await notify({
      userId,
      kind: 'sunday_replan',
      dedupeKey: `sunday-replan:plan${plan.id}:w${nextWeek}`,
      subject: mail.subject,
      text: mail.text,
      html: mail.html,
      href: mail.href,
    })
  }
  return { ...base, status, draftId: draft?.id, email, context: built }
}

function openWeekDraft(row: typeof schema.planWeekDrafts.$inferSelect): OpenWeekDraft {
  const summary = row.summary as unknown as Partial<WeekDraftSummary>
  return {
    id: row.id,
    kind: summary.kind === 'edit' ? 'edit' : 'week',
    createdAt: row.createdAt.toISOString(),
    sessions: (row.sessions as unknown as WeekDraftSession[]).map((s) => ({
      date: s.date,
      type: s.type,
      title: s.title,
      durationMin: s.durationMin,
      workoutText: s.workoutText,
    })),
  }
}

/** Rolling plans with an outline row for the week can be drafted; anything else gets the review-only email. */
async function canFill(plan: typeof schema.trainingPlans.$inferSelect, weekNumber: number): Promise<boolean> {
  if (plan.generationMeta?.fillMode !== 'rolling') return false
  if (!planGenerationInputSchema.safeParse(plan.generationInput).success) return false
  const row = await useDb().query.planWeeks.findFirst({
    where: and(eq(schema.planWeeks.planId, plan.id), eq(schema.planWeeks.weekNumber, weekNumber)),
    columns: { id: true },
  })
  return !!row
}

/** Mark a draft as a Sunday one without adding a source value: the flag lives in `summary`. */
async function markSundayDraft(draft: ApiWeekDraft, why: string[], reviewWeek: number): Promise<ApiWeekDraft> {
  const summary = { ...draft.summary, trigger: 'sunday' as const, why, reviewWeek }
  await useDb()
    .update(schema.planWeekDrafts)
    .set({ summary: summary as unknown as Record<string, unknown> })
    .where(eq(schema.planWeekDrafts.id, draft.id))
  return { ...draft, summary }
}

function emailSessions(draft: ApiWeekDraft | null): EmailSession[] {
  return (draft?.sessions ?? []).map((s) => ({
    date: s.date,
    type: s.type,
    title: s.title,
    durationMin: s.durationMin,
    intent: s.intent,
  }))
}

/**
 * Scheduled pass (hourly). Per-user errors are logged and never stop the loop.
 * Each user is only acted on inside their own Sunday evening window.
 */
export async function runScheduledSundayReplans(): Promise<{
  drafted: number
  emailed: number
  skipped: number
  failed: number
}> {
  const db = useDb()
  const plans = await db.query.trainingPlans.findMany({
    where: eq(schema.trainingPlans.status, 'active'),
    columns: { userId: true },
  })
  let drafted = 0
  let emailed = 0
  let skipped = 0
  let failed = 0
  for (const userId of new Set(plans.map((p) => p.userId))) {
    try {
      const r = await runSundayReplanForUser(userId)
      if (r.status === 'drafted') drafted++
      if (r.email === 'sent') emailed++
      if (r.status.startsWith('skipped')) skipped++
    } catch (err) {
      failed++
      console.error('[plan:sunday-replan] failed for user', userId, err)
    }
  }
  return { drafted, emailed, skipped, failed }
}
