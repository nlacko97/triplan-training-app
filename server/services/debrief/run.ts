import { and, asc, desc, eq, gte, inArray, isNull, lt, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { userLiveWorkouts } from '../../utils/workouts'
import { userToday } from '../technique/load'
import { addDays, clip } from '../coachTools/format'
import { createNote } from '../notes/service'
import { afterSyncPairing } from '../pairing/hooks'
import { nudgeAfterDebrief } from '../notifications/nudges'
import { createCoachData } from '../coachTools/data'
import { loadAiDataPolicy } from '../consent/garminAi'
import { useOpenAi } from '../plan/openai'
import { logAiUsage } from '../../utils/log-ai-usage'
import type { TokenUsage } from '../../utils/ai-pricing'
import { budgetStatus, cheapModel } from '../coachAgent/budget'
import { isReasoningModel } from '../coachAgent/agent'
import { buildDebriefFacts, DEBRIEF_INSTRUCTIONS, debriefModelInput, type DebriefFacts } from './build'
import type { ActivityDebriefRow } from '../../db/schema/debrief'
import type { ApiDebrief, DebriefFeelInput } from '~~/shared/schemas/debrief'
import type { Activity } from '../sync/normalize'

/**
 * Debrief queue. After a sync stores activities (intervals.icu or the Garmin
 * projection), `queueRecentDebriefs` adds a `queued` row for each recent,
 * real session that has none; `processQueuedDebriefs` fills them. Only
 * today's and yesterday's activities qualify, so a first sync or a history
 * backfill never produces a wall of debriefs. Each row is attempted up to 3
 * times (the scheduled task retries failures).
 */

const D = schema.activityDebriefs
const MIN_MOVING_SEC = 10 * 60
const DEBRIEF_SPORTS = ['swim', 'bike', 'run', 'strength', 'ski'] as const
export const MAX_ATTEMPTS = 3

export async function queueRecentDebriefs(userId: string, today?: string): Promise<number> {
  const db = useDb()
  const day = today ?? (await userToday(userId))
  const W = schema.intervalsIcuWorkouts
  const rows = await db
    .select({ externalId: W.externalId, date: W.workoutDate, sport: W.sportType, payload: W.payload })
    .from(W)
    .where(and(userLiveWorkouts(userId), gte(W.workoutDate, addDays(day, -1)), inArray(W.sportType, [...DEBRIEF_SPORTS])))
  const fresh = rows.filter((r) => {
    const a = r.payload as unknown as Activity
    return r.date && (a.movingTimeSec ?? a.durationSec ?? 0) >= MIN_MOVING_SEC
  })
  if (!fresh.length) return 0
  const inserted = await db
    .insert(D)
    .values(fresh.map((r) => ({ userId, externalId: r.externalId, activityDate: r.date!, sport: r.sport })))
    .onConflictDoNothing({ target: [D.userId, D.externalId] })
    .returning({ id: D.id })
  return inserted.length
}

async function writeSummary(
  userId: string,
  facts: DebriefFacts,
  notes: { kind: string; title: string; body: string }[],
  today: string,
): Promise<{ text: string; model: string } | null> {
  const model = cheapModel()
  const resp = await useOpenAi().responses.create({
    model,
    instructions: DEBRIEF_INSTRUCTIONS,
    input: debriefModelInput(facts, notes, today),
    store: false,
    max_output_tokens: 2500,
    ...(isReasoningModel(model) ? { reasoning: { effort: 'low' as const } } : {}),
  })
  const u = resp.usage
  const usage: TokenUsage | null = u
    ? {
        promptTokens: u.input_tokens,
        completionTokens: u.output_tokens,
        totalTokens: u.total_tokens,
        cachedTokens: u.input_tokens_details?.cached_tokens ?? null,
        reasoningTokens: u.output_tokens_details?.reasoning_tokens ?? null,
      }
    : null
  logAiUsage(userId, 'coach_debrief', model, usage)
  const text = resp.output_text?.trim()
  return text ? { text: text.slice(0, 1500), model } : null
}

/**
 * Build one queued debrief. Facts always (the athlete's own page, no AI); the
 * summary unless over budget, no API key, or a Garmin activity without AI
 * consent (Garmin agreement §15.10).
 */
export async function processDebrief(row: ActivityDebriefRow): Promise<void> {
  const db = useDb()
  // Claim it: a concurrent worker that read the same row loses this update.
  const [claimed] = await db
    .update(D)
    .set({ attempts: row.attempts + 1, updatedAt: new Date() })
    .where(and(eq(D.id, row.id), eq(D.status, 'queued'), eq(D.attempts, row.attempts)))
    .returning({ id: D.id })
  if (!claimed) return
  try {
    const [data, policy] = await Promise.all([createCoachData(row.userId, { garmin: 'include' }), loadAiDataPolicy(row.userId)])
    const activity = await data.getActivity(row.externalId)
    if (!activity) {
      await db.update(D).set({ status: 'skipped', error: 'activity gone', updatedAt: new Date() }).where(eq(D.id, row.id))
      return
    }
    const facts = await buildDebriefFacts(data, row.externalId, row.activityDate)
    let summary: { text: string; model: string } | null = null
    const budget = await budgetStatus(row.userId)
    // Garmin-primary athletes' activities are Garmin rows; intervals.icu-primary athletes' are not.
    const aiAllowed = policy.useGarminData || !policy.garminPrimary
    if (!budget.overBudget && aiAllowed && process.env.OPENAI_API_KEY) {
      const notes = await data.listNotes({})
      summary = await writeSummary(row.userId, facts, notes.filter((n) => !n.expired), data.today)
    }
    await db
      .update(D)
      .set({
        status: 'ready',
        facts: facts as unknown as Record<string, unknown>,
        summary: summary?.text ?? null,
        model: summary?.model ?? null,
        error: !aiAllowed ? 'no AI consent for Garmin data: facts only' : budget.overBudget ? 'monthly AI budget reached: facts only' : null,
        updatedAt: new Date(),
      })
      .where(eq(D.id, row.id))
    // Ask "how did it feel?" on the phone while the session is fresh (push-only, never throws).
    await nudgeAfterDebrief(row.userId)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    const final = row.attempts + 1 >= MAX_ATTEMPTS
    await db
      .update(D)
      .set({ status: final ? 'failed' : 'queued', error: message.slice(0, 500), updatedAt: new Date() })
      .where(eq(D.id, row.id))
    console.error(`[debrief] ${row.externalId} attempt ${row.attempts + 1} failed:`, message)
  }
}

export async function processQueuedDebriefs(opts: { userId?: string; limit?: number } = {}): Promise<{ processed: number }> {
  const where = [eq(D.status, 'queued'), lt(D.attempts, MAX_ATTEMPTS)]
  if (opts.userId) where.push(eq(D.userId, opts.userId))
  const rows = await useDb()
    .select()
    .from(D)
    .where(and(...where))
    .orderBy(asc(D.createdAt))
    .limit(opts.limit ?? 20)
  for (const row of rows) await processDebrief(row)
  return { processed: rows.length }
}

/**
 * Called at the end of a sync. Never throws and never blocks the sync: the
 * summaries are written in the background.
 */
export function afterActivitySync(userId: string): void {
  afterSyncPairing(userId)
  void (async () => {
    try {
      if (await queueRecentDebriefs(userId)) await processQueuedDebriefs({ userId })
    } catch (err) {
      console.error('[debrief] post-sync queue failed:', err)
    }
  })()
}

/* ─────────────────────────── Reads for the API ─────────────────────────── */

export function toApiDebrief(row: ActivityDebriefRow, title: string | null): ApiDebrief {
  const facts = row.facts as Partial<DebriefFacts> | null
  return {
    id: row.id,
    externalId: row.externalId,
    activityDate: String(row.activityDate),
    sport: row.sport,
    title,
    status: row.status,
    headline: facts?.headline ?? null,
    summary: row.summary,
    feel:
      row.feelRpe !== null || row.feelNote
        ? { rpe: row.feelRpe, note: row.feelNote, at: (row.feelAt ?? row.updatedAt).toISOString() }
        : null,
    noteId: row.noteId,
    dismissed: row.dismissedAt !== null,
    createdAt: row.createdAt.toISOString(),
  }
}

async function titles(userId: string, externalIds: string[]): Promise<Map<string, string | null>> {
  if (!externalIds.length) return new Map()
  const W = schema.intervalsIcuWorkouts
  const rows = await useDb()
    .select({ externalId: W.externalId, title: sql<string | null>`${W.payload}->>'title'` })
    .from(W)
    .where(and(userLiveWorkouts(userId), inArray(W.externalId, externalIds)))
  return new Map(rows.map((r) => [r.externalId, r.title]))
}

/** Home: debriefs from the last 2 days that the athlete hasn't dismissed. */
export async function recentDebriefs(userId: string, limit = 3): Promise<ApiDebrief[]> {
  const today = await userToday(userId)
  const rows = await useDb()
    .select()
    .from(D)
    .where(and(eq(D.userId, userId), gte(D.activityDate, addDays(today, -1)), isNull(D.dismissedAt), inArray(D.status, ['queued', 'ready'])))
    .orderBy(desc(D.activityDate), desc(D.createdAt))
    .limit(limit)
  const t = await titles(userId, rows.map((r) => r.externalId))
  return rows.map((r) => toApiDebrief(r, t.get(r.externalId) ?? null))
}

export async function debriefForActivity(userId: string, externalId: string): Promise<ApiDebrief | null> {
  const [row] = await useDb()
    .select()
    .from(D)
    .where(and(eq(D.userId, userId), eq(D.externalId, externalId)))
    .limit(1)
  if (!row) return null
  const t = await titles(userId, [externalId])
  return toApiDebrief(row, t.get(externalId) ?? null)
}

/* ─────────────────────────── The athlete's answer ──────────────────────── */

/**
 * Store "how did it feel?" for any of the athlete's activities (a row is
 * created when the activity never got a debrief). With `saveAs` the note also
 * goes into the notebook, so the coach keeps it beyond this session.
 */
export async function saveFeel(
  userId: string,
  externalId: string,
  input: DebriefFeelInput,
): Promise<ApiDebrief | null> {
  const db = useDb()
  const W = schema.intervalsIcuWorkouts
  const [act] = await db
    .select({ date: W.workoutDate, sport: W.sportType, title: sql<string | null>`${W.payload}->>'title'` })
    .from(W)
    .where(and(userLiveWorkouts(userId), eq(W.externalId, externalId)))
    .limit(1)
  if (!act?.date) return null
  const now = new Date()
  const note = input.note?.trim() || null
  const [row] = await db
    .insert(D)
    .values({ userId, externalId, activityDate: act.date, sport: act.sport, status: 'skipped', feelRpe: input.rpe, feelNote: note, feelAt: now })
    .onConflictDoUpdate({
      target: [D.userId, D.externalId],
      set: { feelRpe: input.rpe, feelNote: note, feelAt: now, updatedAt: now },
    })
    .returning()
  let saved = row!
  if (input.saveAs && note && !saved.noteId) {
    const today = await userToday(userId)
    const created = await createNote(
      userId,
      {
        kind: input.saveAs,
        title: clip(`${act.date} ${act.sport ?? 'session'}: ${note}`, 150)!,
        body: [`After "${act.title ?? externalId}" (${externalId})`, input.rpe ? `RPE ${input.rpe}/10` : null, note].filter(Boolean).join('\n'),
        effectiveDate: act.date,
        expiresAt: null,
      },
      'user',
      today,
    )
    const [linked] = await db.update(D).set({ noteId: created.id }).where(eq(D.id, saved.id)).returning()
    saved = linked ?? saved
  }
  return toApiDebrief(saved, act.title)
}

export async function dismissDebrief(userId: string, externalId: string): Promise<boolean> {
  const rows = await useDb()
    .update(D)
    .set({ dismissedAt: new Date(), updatedAt: new Date() })
    .where(and(eq(D.userId, userId), eq(D.externalId, externalId)))
    .returning({ id: D.id })
  return rows.length > 0
}
