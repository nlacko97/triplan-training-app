import { and, desc, eq } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { applyAction, revertAction, type AppliedChange } from '../coach/apply'
import type { CoachAction } from '~~/shared/schemas/coach'
import { assessReadiness } from './engine'
import { loadEngineInput } from './load'
import type {
  AdjustProposal,
  AdjustSession,
  ReadinessDayState,
  ReadinessTodayResponse,
} from './types'

/**
 * Orchestration for the daily readiness adjustment: assess, apply, revert,
 * dismiss. Per-day state lives in `ai_insights` (kind `readiness_day`,
 * scopeId = local date) so no new table is needed. Everything is idempotent
 * per day: re-applying the same proposal returns the applied state, dismissing
 * twice is a no-op, and a revert returns the day to `pending`.
 */

const KIND = 'readiness_day'

type DayPayload = {
  state: ReadinessDayState
  proposalId: string | null
  planId: number | null
  /** One entry per applied action, in apply order (revert walks it backwards). */
  applied: Array<{ action: CoachAction; change: AppliedChange }>
  proposal: AdjustProposal | null
  plannedToday: AdjustSession[]
  status: string | null
  whyLine: string | null
  appliedAt: string | null
  updatedAt: string
}

type DayRow = { id: number; payload: DayPayload }

async function readDay(userId: string, date: string): Promise<DayRow | null> {
  const db = useDb()
  const row = await db.query.aiInsights.findFirst({
    where: and(
      eq(schema.aiInsights.userId, userId),
      eq(schema.aiInsights.kind, KIND),
      eq(schema.aiInsights.scopeId, date),
    ),
    orderBy: [desc(schema.aiInsights.id)],
  })
  return row ? { id: row.id, payload: row.payload as unknown as DayPayload } : null
}

async function writeDay(userId: string, date: string, existing: DayRow | null, payload: DayPayload) {
  const db = useDb()
  const value = { ...payload, updatedAt: new Date().toISOString() } as unknown as Record<string, unknown>
  if (existing) {
    await db.update(schema.aiInsights).set({ payload: value }).where(eq(schema.aiInsights.id, existing.id))
  } else {
    await db.insert(schema.aiInsights).values({ userId, kind: KIND, scopeId: date, payload: value })
  }
}

const blank = (): DayPayload => ({
  state: 'pending',
  proposalId: null,
  planId: null,
  applied: [],
  proposal: null,
  plannedToday: [],
  status: null,
  whyLine: null,
  appliedAt: null,
  updatedAt: new Date().toISOString(),
})

export async function getReadinessToday(userId: string): Promise<ReadinessTodayResponse> {
  const loaded = await loadEngineInput(userId)
  const day = await readDay(userId, loaded.input.todayIso)
  const hasPlan = loaded.input.slice !== null

  if (day?.payload.state === 'applied' && day.payload.proposal) {
    // The plan now shows the adjusted day; present the stored before/after so
    // the card can keep toggling and offer Undo.
    const live = assessReadiness(loaded.input)
    return {
      ...live,
      status: (day.payload.status as typeof live.status) ?? live.status,
      whyLine: day.payload.whyLine ?? live.whyLine,
      todaySessions: day.payload.plannedToday,
      proposal: day.payload.proposal,
      state: 'applied',
      adjustmentId: day.id,
      appliedAt: day.payload.appliedAt,
      hasPlan,
    }
  }

  const live = assessReadiness(loaded.input)
  const state: ReadinessDayState = day?.payload.state === 'dismissed' ? 'dismissed' : 'pending'
  return { ...live, state, adjustmentId: day?.id ?? null, appliedAt: null, hasPlan }
}

export class AdjustConflict extends Error {
  constructor(
    message: string,
    readonly statusCode = 409,
  ) {
    super(message)
  }
}

export async function applyReadinessProposal(
  userId: string,
  proposalId: string,
): Promise<ReadinessTodayResponse> {
  const loaded = await loadEngineInput(userId)
  const date = loaded.input.todayIso
  const day = await readDay(userId, date)

  if (day?.payload.state === 'applied') {
    if (day.payload.proposalId === proposalId) return getReadinessToday(userId) // idempotent
    throw new AdjustConflict("Today's plan was already adjusted. Undo it first.")
  }

  const assessment = assessReadiness(loaded.input)
  const proposal = assessment.proposal
  if (proposal.id !== proposalId) {
    throw new AdjustConflict('The plan or your readiness changed since this suggestion — refresh and review it again.')
  }
  if (proposal.kind === 'none' || !proposal.actions.length) {
    throw new AdjustConflict('There is nothing to apply for today.', 400)
  }
  if (!proposal.policy.approved) {
    throw new AdjustConflict('This change breaks plan rules and cannot be applied.', 400)
  }
  if (loaded.planId === null) throw new AdjustConflict('No active plan.', 400)

  const applied: DayPayload['applied'] = []
  try {
    for (const action of proposal.actions) {
      const change = await applyAction(userId, loaded.planId, action)
      applied.push({ action, change })
    }
  } catch (err) {
    // All-or-nothing: unwind whatever already landed.
    for (const a of [...applied].reverse()) {
      await revertAction(userId, loaded.planId, a.action, a.change.before, a.change.after).catch(() => {})
    }
    throw createError({
      statusCode: 500,
      statusMessage: err instanceof Error ? err.message : 'Applying the adjustment failed.',
    })
  }

  await writeDay(userId, date, day, {
    ...(day?.payload ?? blank()),
    state: 'applied',
    proposalId: proposal.id,
    planId: loaded.planId,
    applied,
    proposal,
    plannedToday: assessment.todaySessions,
    status: assessment.status,
    whyLine: assessment.whyLine,
    appliedAt: new Date().toISOString(),
    updatedAt: '',
  })
  return getReadinessToday(userId)
}

export async function revertReadinessAdjustment(userId: string): Promise<ReadinessTodayResponse> {
  const loaded = await loadEngineInput(userId)
  const date = loaded.input.todayIso
  const day = await readDay(userId, date)
  if (!day || day.payload.state !== 'applied') return getReadinessToday(userId) // idempotent
  const planId = day.payload.planId
  if (planId === null) throw new AdjustConflict('No plan recorded for this adjustment.', 400)

  for (const a of [...day.payload.applied].reverse()) {
    await revertAction(userId, planId, a.action, a.change.before, a.change.after)
  }
  await writeDay(userId, date, day, {
    ...blank(),
    state: 'pending',
  })
  return getReadinessToday(userId)
}

export async function dismissReadiness(userId: string): Promise<ReadinessTodayResponse> {
  const loaded = await loadEngineInput(userId)
  const date = loaded.input.todayIso
  const day = await readDay(userId, date)
  if (day?.payload.state === 'applied') {
    throw new AdjustConflict('Undo the adjustment before dismissing it.')
  }
  if (day?.payload.state !== 'dismissed') {
    await writeDay(userId, date, day, { ...(day?.payload ?? blank()), state: 'dismissed' })
  }
  return getReadinessToday(userId)
}
