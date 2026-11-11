import { and, count, desc, eq, gte } from 'drizzle-orm'
import { useDb, schema } from '../db/client'
import type { RateLimitStatus } from '~~/shared/schemas/coach'

/**
 * Sliding-window rate limiter backed by `rate_limit_events`.
 *
 * - admins (`user.role === 'admin'`) bypass entirely.
 * - non-admin: `consumeRateLimit` wraps the SELECT COUNT + INSERT in a single
 *   DB transaction so the check and the write are atomic on the same connection.
 *   READ COMMITTED isolation is sufficient for the user base we target — two
 *   concurrent requests from the same user within microseconds could both slip
 *   through, but that window is tiny and far narrower than the previous
 *   two-separate-transaction approach.
 */

export type RateLimitOptions = {
  key: string
  limit: number
  windowSeconds: number
}

const DAY_SECONDS = 24 * 60 * 60

export const RATE_LIMITS = {
  coachMessageDaily: { key: 'coach_message', limit: 30, windowSeconds: DAY_SECONDS },
  planGenerationDaily: { key: 'plan_generation', limit: 2, windowSeconds: DAY_SECONDS },
  planGenerationWeekly: { key: 'plan_generation_weekly', limit: 5, windowSeconds: 7 * DAY_SECONDS },
  syncManual: { key: 'manual_sync', limit: 10, windowSeconds: 3600 },
  weekFillDaily: { key: 'week_fill', limit: 6, windowSeconds: DAY_SECONDS },
  friendRequestDaily: { key: 'friend_request', limit: 30, windowSeconds: DAY_SECONDS },
  friendSearchHourly: { key: 'friend_search', limit: 120, windowSeconds: 3600 },
  friendInviteDaily: { key: 'friend_invite', limit: 30, windowSeconds: DAY_SECONDS },
} as const satisfies Record<string, RateLimitOptions>

/**
 * Check whether a user can perform an action. Returns the status — does NOT
 * insert. Used by GET rate-limit status endpoints.
 */
export async function checkRateLimit(
  userId: string,
  opts: RateLimitOptions,
): Promise<RateLimitStatus> {
  const db = useDb()
  const u = await db.query.user.findFirst({
    where: eq(schema.user.id, userId),
    columns: { role: true },
  })
  if (u?.role === 'admin') return makeStatus(opts, 0, true)

  const since = new Date(Date.now() - opts.windowSeconds * 1000)
  const [row] = await db
    .select({ used: count() })
    .from(schema.rateLimitEvents)
    .where(
      and(
        eq(schema.rateLimitEvents.userId, userId),
        eq(schema.rateLimitEvents.key, opts.key),
        gte(schema.rateLimitEvents.occurredAt, since),
      ),
    )
  return makeStatus(opts, Number(row?.used ?? 0), false)
}

/**
 * Atomically records the event and returns the new status.
 * Throws 429 if the limit is already met.
 *
 * The SELECT and INSERT run inside a single transaction so the check-then-write
 * is serialized on one DB connection. Throwing the sentinel inside the
 * transaction causes Drizzle to roll back before the INSERT commits, ensuring
 * nothing is consumed when the limit is exceeded.
 */
export async function consumeRateLimit(
  userId: string,
  opts: RateLimitOptions,
): Promise<RateLimitStatus> {
  const db = useDb()

  const u = await db.query.user.findFirst({
    where: eq(schema.user.id, userId),
    columns: { role: true },
  })
  if (u?.role === 'admin') return makeStatus(opts, 0, true)

  const since = new Date(Date.now() - opts.windowSeconds * 1000)

  // Sentinel error class — distinguishes "limit hit" from real DB errors so
  // we can convert it to a 429 outside the transaction.
  class LimitExceeded extends Error {
    used: number
    constructor(used: number) {
      super('__limit_exceeded__')
      this.used = used
    }
  }

  let usedAfter: number
  try {
    usedAfter = await db.transaction(async (tx) => {
      const [row] = await tx
        .select({ used: count() })
        .from(schema.rateLimitEvents)
        .where(
          and(
            eq(schema.rateLimitEvents.userId, userId),
            eq(schema.rateLimitEvents.key, opts.key),
            gte(schema.rateLimitEvents.occurredAt, since),
          ),
        )
      const current = Number(row?.used ?? 0)
      // Throw before INSERT so the transaction rolls back with nothing persisted.
      if (current >= opts.limit) throw new LimitExceeded(current)
      await tx.insert(schema.rateLimitEvents).values({
        userId,
        key: opts.key,
        occurredAt: new Date(),
      })
      return current + 1
    })
  } catch (err) {
    if (err instanceof LimitExceeded) {
      throw createError({
        statusCode: 429,
        statusMessage: `Rate limit reached: ${opts.limit} per ${humanizeSeconds(opts.windowSeconds)}. Try again after ${makeStatus(opts, err.used, false).resetAt}.`,
        data: makeStatus(opts, err.used, false),
      })
    }
    throw err
  }

  return makeStatus(opts, usedAfter, false)
}

/**
 * Refund one previously consumed event — call when the rate-limited action
 * failed (e.g. the OpenAI call behind plan generation errored) so a failure
 * doesn't burn the user's quota. Deletes the most recent event for this
 * user/key inside the window; no-op for admins (nothing was recorded) or when
 * there's nothing to refund. Never throws — a failed refund must not mask the
 * original error.
 */
export async function releaseRateLimit(userId: string, opts: RateLimitOptions): Promise<void> {
  try {
    const db = useDb()
    const since = new Date(Date.now() - opts.windowSeconds * 1000)
    const [latest] = await db
      .select({ id: schema.rateLimitEvents.id })
      .from(schema.rateLimitEvents)
      .where(
        and(
          eq(schema.rateLimitEvents.userId, userId),
          eq(schema.rateLimitEvents.key, opts.key),
          gte(schema.rateLimitEvents.occurredAt, since),
        ),
      )
      .orderBy(desc(schema.rateLimitEvents.occurredAt), desc(schema.rateLimitEvents.id))
      .limit(1)
    if (!latest) return
    await db.delete(schema.rateLimitEvents).where(eq(schema.rateLimitEvents.id, latest.id))
  } catch (err) {
    console.error('[rate-limit] failed to release %s for %s', opts.key, userId, err)
  }
}

function makeStatus(opts: RateLimitOptions, used: number, bypassed: boolean): RateLimitStatus {
  const remaining = bypassed ? Number.POSITIVE_INFINITY : Math.max(0, opts.limit - used)
  const resetAt = new Date(Date.now() + opts.windowSeconds * 1000).toISOString()
  return {
    key: opts.key,
    limit: opts.limit,
    used,
    remaining,
    windowSeconds: opts.windowSeconds,
    resetAt,
    bypassed,
  }
}

function humanizeSeconds(seconds: number): string {
  if (seconds >= DAY_SECONDS) return `${Math.round(seconds / DAY_SECONDS)} day(s)`
  if (seconds >= 3600) return `${Math.round(seconds / 3600)} hour(s)`
  return `${seconds}s`
}
