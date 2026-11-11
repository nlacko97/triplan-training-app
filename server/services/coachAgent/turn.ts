import { randomUUID } from 'node:crypto'
import { and, asc, eq, inArray } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { useOpenAi } from '../plan/openai'
import { createCoachData } from '../coachTools/data'
import { assertAiAvailable } from '../consent/garminAi'
import { createDraftWriter } from '../plan/weekDraft'
import type { CoachData } from '../coachTools/types'
import { logAiUsage } from '../../utils/log-ai-usage'
import { hydrateThread } from '../coach/hydrate'
import type { CoachThreadDto } from '~~/shared/schemas/coach'
import { openAiStream, runCoachAgent, type AgentEvent, type AgentResult, type ChatTurn } from './agent'
import { buildAthleteContext } from './prompt'
import { pickChatModel } from './budget'
import { buildCardRows, cardHistoryLine } from './cards'

/**
 * One chat turn in a coach thread: store the user message, run the agent with
 * the thread's history, store the reply, its proposal cards and the usage.
 * Shared by the streaming and the plain JSON endpoint.
 */

/** History the model sees: the last messages of the thread, newest kept. */
export const HISTORY_MAX_MESSAGES = 30
export const HISTORY_MAX_CHARS = 60_000
const HISTORY_MESSAGE_CHARS = 12_000

type HistoryRow = { id: string; role: string; content: string }
type CardRow = { messageId: string | null; actionType: string; status: string; preview: unknown }

/**
 * Earlier turns as plain text. Tool calls and outputs are not replayed (the
 * reply carries what mattered); each assistant reply is followed by the fate
 * of its proposals so the model knows what the athlete accepted.
 */
export function historyTurns(rows: HistoryRow[], cards: CardRow[]): ChatTurn[] {
  const cardsByMsg = new Map<string, string[]>()
  for (const c of cards) {
    if (!c.messageId) continue
    const list = cardsByMsg.get(c.messageId) ?? []
    list.push(cardHistoryLine(c))
    cardsByMsg.set(c.messageId, list)
  }
  const turns: ChatTurn[] = []
  for (const m of rows.slice(-HISTORY_MAX_MESSAGES)) {
    if (m.role !== 'user' && m.role !== 'assistant') continue
    let content = m.content.length > HISTORY_MESSAGE_CHARS ? `${m.content.slice(0, HISTORY_MESSAGE_CHARS)}…` : m.content
    const extra = cardsByMsg.get(m.id)
    if (extra?.length) content += `\n\n${extra.join('\n')}`
    turns.push({ role: m.role, content })
  }
  // Keep the newest turns within the character budget.
  let total = 0
  let start = turns.length
  while (start > 0 && total + turns[start - 1]!.content.length <= HISTORY_MAX_CHARS) {
    total += turns[start - 1]!.content.length
    start--
  }
  const kept = turns.slice(start)
  // The Responses API is happiest when history starts with the athlete.
  while (kept.length && kept[0]!.role === 'assistant') kept.shift()
  return kept
}

export function titleFrom(text: string): string {
  const t = text.trim().replace(/\s+/g, ' ')
  return t.length > 60 ? `${t.slice(0, 57)}…` : t
}

export type TurnResult = {
  thread: CoachThreadDto
  assistantMessageId: string
  result: AgentResult
  fallback: boolean
}

export async function runThreadTurn(args: {
  userId: string
  threadId: string
  content: string
  onEvent?: (e: AgentEvent) => void
}): Promise<TurnResult> {
  // Garmin-primary athletes need AI consent first (Garmin agreement §15.10).
  await assertAiAvailable(args.userId)
  const db = useDb()
  const M = schema.coachThreadMessages
  const A = schema.coachActions

  const thread = await db.query.coachThreads.findFirst({
    where: and(eq(schema.coachThreads.id, args.threadId), eq(schema.coachThreads.userId, args.userId)),
  })
  if (!thread) throw createError({ statusCode: 404, statusMessage: 'Thread not found' })

  const [priorRows, user] = await Promise.all([
    db.query.coachThreadMessages.findMany({ where: eq(M.threadId, args.threadId), orderBy: [asc(M.createdAt)] }),
    db.query.user.findFirst({ where: eq(schema.user.id, args.userId), columns: { name: true } }),
  ])
  const priorIds = priorRows.map((m) => m.id)
  const priorCards = priorIds.length
    ? await db
        .select({ messageId: A.messageId, actionType: A.actionType, status: A.status, preview: A.preview })
        .from(A)
        .where(inArray(A.messageId, priorIds))
    : []

  const userMessageId = randomUUID()
  await db.insert(M).values({ id: userMessageId, threadId: args.threadId, role: 'user', content: args.content, createdAt: new Date() })

  let result: AgentResult
  let fallback = false
  let data: CoachData
  try {
    const picked = await pickChatModel(args.userId)
    fallback = picked.fallback
    data = await createCoachData(args.userId)
    const context = await buildAthleteContext(data, user?.name ?? null)
    result = await runCoachAgent({
      data,
      drafts: createDraftWriter(args.userId),
      model: picked.model,
      context,
      history: historyTurns(priorRows, priorCards),
      message: args.content,
      stream: openAiStream(useOpenAi()),
      onEvent: args.onEvent,
      cacheKey: `coach:${args.userId}`,
    })
  } catch (err) {
    // Leave no orphan question behind, so a retry starts clean.
    await db.delete(M).where(eq(M.id, userMessageId))
    throw err
  }
  logAiUsage(args.userId, 'coach_chat', result.model, result.usage)

  const assistantMessageId = randomUUID()
  await db.insert(M).values({
    id: assistantMessageId,
    threadId: args.threadId,
    role: 'assistant',
    content: result.text || '_(No answer: the model returned nothing. Try rephrasing.)_',
    meta: {
      model: result.model,
      latencyMs: result.latencyMs,
      ttftMs: result.ttftMs,
      usage: result.usage,
      costUsd: result.costUsd,
      rounds: result.rounds,
      toolCalls: result.toolCalls.map((t) => ({ name: t.name, ok: t.ok, ms: t.ms, args: t.args, outputChars: t.outputChars, error: t.error })),
      fallbackModel: fallback || undefined,
      incomplete: result.incomplete || undefined,
      verification: result.verification.retried || result.verification.remaining.length ? result.verification : undefined,
    },
    createdAt: new Date(),
  })

  const cardRows = await buildCardRows(result.proposals, { threadId: args.threadId, messageId: assistantMessageId, data })
  if (cardRows.length) await db.insert(A).values(cardRows)

  const untitled = priorRows.length === 0 && /^Coaching · /.test(thread.title)
  await db
    .update(schema.coachThreads)
    .set({ updatedAt: new Date(), ...(untitled ? { title: titleFrom(args.content) } : {}) })
    .where(eq(schema.coachThreads.id, args.threadId))

  const [fresh, messageRows, actionRows] = await Promise.all([
    db.query.coachThreads.findFirst({ where: eq(schema.coachThreads.id, args.threadId) }),
    db.query.coachThreadMessages.findMany({ where: eq(M.threadId, args.threadId), orderBy: [asc(M.createdAt)] }),
    db.query.coachActions.findMany({ where: eq(A.threadId, args.threadId), orderBy: [asc(A.createdAt), asc(A.id)] }),
  ])
  return { thread: hydrateThread(fresh!, messageRows, actionRows), assistantMessageId, result, fallback }
}
