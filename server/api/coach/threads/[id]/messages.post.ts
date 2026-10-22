import { randomUUID } from 'node:crypto'
import { and, asc, eq } from 'drizzle-orm'
import { requireAuth } from '../../../../utils/require-auth'
import { useDb, schema } from '../../../../db/client'
import { consumeRateLimit, RATE_LIMITS } from '../../../../utils/rate-limit'
import { logAiUsage } from '../../../../utils/log-ai-usage'
import { buildCoachContext } from '../../../../services/coach/context'
import { generateCoachReply } from '../../../../services/coach/openai'
import { evaluateActions } from '../../../../services/coach/policy'
import { buildPreview } from '../../../../services/coach/apply'
import { hydrateAction, hydrateThread } from '../../../../services/coach/hydrate'
import {
  sendMessageInputSchema,
  type CoachActionDto,
  type CoachActionStatus,
  type CoachAction,
  type CoachMessageDto,
  type CoachThreadDto,
  type PolicyRiskLevel,
  type RateLimitStatus,
} from '~~/shared/schemas/coach'

/**
 * Send a user message and get the assistant's reply + previewed actions back.
 *
 * Flow:
 *   1. Rate-limit check + consume.
 *   2. Build coach context (athlete, plan slice, recent activity).
 *   3. Call OpenAI for an `assistantMessage` + actions[].
 *   4. Run actions through the policy engine.
 *   5. Persist: user message → assistant message → coach_actions (status =
 *      pending|rejected based on policy verdict, never auto-applied).
 *   6. Return the hydrated thread + assistant message + actions in one
 *      response so the UI can render without a second fetch.
 */
export default defineEventHandler(
  async (
    event,
  ): Promise<{
    message: CoachMessageDto
    actions: CoachActionDto[]
    thread: CoachThreadDto
    rateLimit: RateLimitStatus
    meta: { model: string; latencyMs: number; intent: string }
  }> => {
    const user = requireAuth(event)
    const threadId = getRouterParam(event, 'id')
    if (!threadId) throw createError({ statusCode: 400, statusMessage: 'Missing thread id' })

    const body = await readBody(event)
    const parsed = sendMessageInputSchema.safeParse(body)
    if (!parsed.success) {
      throw createError({
        statusCode: 400,
        statusMessage: 'Invalid message payload',
        data: parsed.error.flatten(),
      })
    }

    const db = useDb()
    const thread = await db.query.coachThreads.findFirst({
      where: and(
        eq(schema.coachThreads.id, threadId),
        eq(schema.coachThreads.userId, user.id),
      ),
    })
    if (!thread) throw createError({ statusCode: 404, statusMessage: 'Thread not found' })

    const rateLimit = await consumeRateLimit(user.id, RATE_LIMITS.coachMessageDaily)

    const context = await buildCoachContext(user.id)
    if (!context) {
      throw createError({
        statusCode: 400,
        statusMessage:
          'No active plan. Generate a plan first — the coach needs your training calendar to give useful advice.',
      })
    }

    /* Insert user message */
    const userMessageId = randomUUID()
    const userInsertedAt = new Date()
    await db.insert(schema.coachThreadMessages).values({
      id: userMessageId,
      threadId,
      role: 'user',
      content: parsed.data.content,
      createdAt: userInsertedAt,
    })

    /* Load history (everything up to and including the user message) */
    const historyRows = await db.query.coachThreadMessages.findMany({
      where: eq(schema.coachThreadMessages.threadId, threadId),
      orderBy: [asc(schema.coachThreadMessages.createdAt)],
    })
    const historyDtos: CoachMessageDto[] = historyRows.map((m) => ({
      id: m.id,
      role: m.role as CoachMessageDto['role'],
      content: m.content,
      createdAt: m.createdAt.toISOString(),
      meta: m.meta,
      actions: [],
    }))

    /* AI call */
    const ai = await generateCoachReply({
      userMessage: parsed.data.content,
      history: historyDtos.slice(0, -1), // exclude the just-inserted user msg
      context,
    })
    logAiUsage(user.id, 'coach', ai.model, ai.usage)

    /* Policy evaluation on proposed actions */
    const proposedActions: CoachAction[] = ai.reply.actions
    const policy = evaluateActions(proposedActions, context.slice)

    /* Insert assistant message */
    const assistantMessageId = randomUUID()
    await db.insert(schema.coachThreadMessages).values({
      id: assistantMessageId,
      threadId,
      role: 'assistant',
      content: ai.reply.assistantMessage,
      meta: {
        model: ai.model,
        latencyMs: ai.latencyMs,
        usage: ai.usage,
        intent: ai.reply.detectedIntent,
        safetyNotes: ai.reply.safetyNotes,
        followUpQuestions: ai.reply.followUpQuestions,
      },
      createdAt: new Date(),
    })

    /* Build previews + insert coach_actions */
    const actionInserts: CoachActionDto[] = []
    for (let i = 0; i < proposedActions.length; i++) {
      const action = proposedActions[i]!
      const verdict = policy.actionResults[i]
      const preview = buildPreview(action, context.slice)
      const status: CoachActionStatus = verdict?.status === 'rejected' ? 'rejected' : 'pending'
      const riskLevel: PolicyRiskLevel = verdict?.riskLevel ?? 'low'
      const [row] = await db
        .insert(schema.coachActions)
        .values({
          threadId,
          messageId: assistantMessageId,
          planId: context.slice.planId,
          actionType: action.type,
          payload: action as unknown as Record<string, unknown>,
          preview: preview as unknown as Record<string, unknown>,
          status,
          riskLevel,
          policyEvaluation: (verdict ?? null) as Record<string, unknown> | null,
          createdAt: new Date(),
        })
        .returning()
      if (row) actionInserts.push(hydrateAction(row))
    }

    /* Bump thread updatedAt for sidebar ordering */
    await db
      .update(schema.coachThreads)
      .set({ updatedAt: new Date() })
      .where(eq(schema.coachThreads.id, threadId))

    /* Refetch thread + messages + actions for a consistent response shape */
    const [refreshedThread, messageRows, actionRows] = await Promise.all([
      db.query.coachThreads.findFirst({ where: eq(schema.coachThreads.id, threadId) }),
      db.query.coachThreadMessages.findMany({
        where: eq(schema.coachThreadMessages.threadId, threadId),
        orderBy: [asc(schema.coachThreadMessages.createdAt)],
      }),
      db.query.coachActions.findMany({
        where: eq(schema.coachActions.threadId, threadId),
        orderBy: [asc(schema.coachActions.createdAt)],
      }),
    ])
    const dto = hydrateThread(refreshedThread!, messageRows, actionRows)

    const assistantDto = dto.messages.find((m) => m.id === assistantMessageId)!

    return {
      message: assistantDto,
      actions: actionInserts,
      thread: dto,
      rateLimit,
      meta: {
        model: ai.model,
        latencyMs: ai.latencyMs,
        intent: ai.reply.detectedIntent,
      },
    }
  },
)
