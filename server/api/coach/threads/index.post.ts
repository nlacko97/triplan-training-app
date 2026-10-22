import { randomUUID } from 'node:crypto'
import { requireAuth } from '../../../utils/require-auth'
import { useDb, schema } from '../../../db/client'
import {
  createThreadInputSchema,
  type CoachThreadSummary,
} from '~~/shared/schemas/coach'

/**
 * Create a new coach thread. Title is optional — if omitted, we use a date
 * stamp and let the first user message become the working subject.
 */
export default defineEventHandler(async (event): Promise<{ thread: CoachThreadSummary }> => {
  const user = requireAuth(event)
  const body = await readBody(event)
  const parsed = createThreadInputSchema.safeParse(body ?? {})
  if (!parsed.success) {
    throw createError({
      statusCode: 400,
      statusMessage: 'Invalid thread payload',
      data: parsed.error.flatten(),
    })
  }

  const db = useDb()
  const id = randomUUID()
  const title = parsed.data.title?.trim() || defaultTitle()

  const [row] = await db
    .insert(schema.coachThreads)
    .values({ id, userId: user.id, title })
    .returning()
  if (!row) throw createError({ statusCode: 500, statusMessage: 'Failed to create thread.' })

  return {
    thread: {
      id: row.id,
      title: row.title,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      messageCount: 0,
      pendingActionCount: 0,
      appliedActionCount: 0,
      lastMessagePreview: null,
    },
  }
})

function defaultTitle(): string {
  const now = new Date()
  return `Coaching · ${now.toLocaleDateString('en-US', { day: '2-digit', month: 'short' })}`
}
