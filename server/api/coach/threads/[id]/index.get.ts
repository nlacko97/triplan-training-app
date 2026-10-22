import { and, asc, eq } from 'drizzle-orm'
import { requireAuth } from '../../../../utils/require-auth'
import { useDb, schema } from '../../../../db/client'
import { hydrateThread } from '../../../../services/coach/hydrate'
import type { CoachThreadDto } from '~~/shared/schemas/coach'

/**
 * Return a single thread with its full message history and proposed/applied
 * actions. Actions are attached to the message they originated from so the UI
 * can render them inline in the transcript.
 */
export default defineEventHandler(async (event): Promise<CoachThreadDto> => {
  const user = requireAuth(event)
  const threadId = getRouterParam(event, 'id')
  if (!threadId) throw createError({ statusCode: 400, statusMessage: 'Missing thread id' })

  const db = useDb()
  const thread = await db.query.coachThreads.findFirst({
    where: and(eq(schema.coachThreads.id, threadId), eq(schema.coachThreads.userId, user.id)),
  })
  if (!thread) throw createError({ statusCode: 404, statusMessage: 'Thread not found' })

  const [messageRows, actionRows] = await Promise.all([
    db.query.coachThreadMessages.findMany({
      where: eq(schema.coachThreadMessages.threadId, threadId),
      orderBy: [asc(schema.coachThreadMessages.createdAt)],
    }),
    db.query.coachActions.findMany({
      where: eq(schema.coachActions.threadId, threadId),
      orderBy: [asc(schema.coachActions.createdAt)],
    }),
  ])

  return hydrateThread(thread, messageRows, actionRows)
})
