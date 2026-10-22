import { desc, eq, sql } from 'drizzle-orm'
import { requireAuth } from '../../../utils/require-auth'
import { useDb, schema } from '../../../db/client'
import type { CoachThreadSummary } from '~~/shared/schemas/coach'

/**
 * List the user's coach threads, newest-updated first. We hydrate counts via
 * correlated subqueries so the sidebar always shows accurate pending-actions
 * badges without a second round-trip.
 *
 * NOTE: Drizzle's sql`` template renders column refs without table qualifiers
 * inside subqueries, so we use raw SQL strings for the correlated WHERE clauses
 * to ensure Postgres gets fully-qualified "table"."column" references.
 */
export default defineEventHandler(async (event): Promise<{ threads: CoachThreadSummary[] }> => {
  const user = requireAuth(event)
  const db = useDb()

  const rows = await db
    .select({
      id: schema.coachThreads.id,
      title: schema.coachThreads.title,
      createdAt: schema.coachThreads.createdAt,
      updatedAt: schema.coachThreads.updatedAt,
      messageCount: sql<number>`(
        SELECT COUNT(*)::int FROM coach_thread_messages
        WHERE coach_thread_messages.thread_id = coach_threads.id
      )`,
      pendingActionCount: sql<number>`(
        SELECT COUNT(*)::int FROM coach_actions
        WHERE coach_actions.thread_id = coach_threads.id
          AND coach_actions.status = 'pending'
      )`,
      appliedActionCount: sql<number>`(
        SELECT COUNT(*)::int FROM coach_actions
        WHERE coach_actions.thread_id = coach_threads.id
          AND coach_actions.status = 'applied'
      )`,
      lastMessagePreview: sql<string | null>`(
        SELECT content
        FROM coach_thread_messages
        WHERE coach_thread_messages.thread_id = coach_threads.id
        ORDER BY created_at DESC
        LIMIT 1
      )`,
    })
    .from(schema.coachThreads)
    .where(eq(schema.coachThreads.userId, user.id))
    .orderBy(desc(schema.coachThreads.updatedAt))

  const threads: CoachThreadSummary[] = rows.map((r) => ({
    id: r.id,
    title: r.title,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    messageCount: r.messageCount ?? 0,
    pendingActionCount: r.pendingActionCount ?? 0,
    appliedActionCount: r.appliedActionCount ?? 0,
    lastMessagePreview: r.lastMessagePreview ? r.lastMessagePreview.slice(0, 160) : null,
  }))

  return { threads }
})
