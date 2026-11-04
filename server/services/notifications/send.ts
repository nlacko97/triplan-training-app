import { eq } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { sendMail } from '../../utils/mailer'
import type { NotificationPrefs } from '../../db/schema/notifications'

/**
 * Shared notification helper for the Sunday re-plan and Friends v1.
 *
 * - Respects `notification_prefs` (no row = all on).
 * - Dedupes on (userId, dedupeKey): the second call with the same key is a
 *   no-op, so scheduled jobs can safely re-run.
 * - Email only in v1 (Resend through `sendMail`; logs to console without a key).
 *   Web push will be another channel here, not a new helper.
 */

export type NotificationKind = 'sunday_replan' | 'friend_request' | 'shared_session_invite'

/** Which preference switch gates each kind. */
const PREF_FOR: Record<NotificationKind, keyof Pick<NotificationPrefs, 'sundayReplan' | 'friendEmail'>> = {
  sunday_replan: 'sundayReplan',
  friend_request: 'friendEmail',
  shared_session_invite: 'friendEmail',
}

export const DEFAULT_PREFS = { sundayReplan: true, friendEmail: true } as const

export async function getNotificationPrefs(userId: string): Promise<{ sundayReplan: boolean; friendEmail: boolean }> {
  const row = await useDb().query.notificationPrefs.findFirst({
    where: eq(schema.notificationPrefs.userId, userId),
  })
  return row ? { sundayReplan: row.sundayReplan, friendEmail: row.friendEmail } : { ...DEFAULT_PREFS }
}

export async function setNotificationPrefs(
  userId: string,
  patch: Partial<{ sundayReplan: boolean; friendEmail: boolean }>,
): Promise<{ sundayReplan: boolean; friendEmail: boolean }> {
  const next = { ...(await getNotificationPrefs(userId)), ...patch }
  await useDb()
    .insert(schema.notificationPrefs)
    .values({ userId, ...next, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: schema.notificationPrefs.userId,
      set: { ...next, updatedAt: new Date() },
    })
  return next
}

/** Absolute link into the app for emails. */
export function appUrl(path: string): string {
  const base = (process.env.APP_URL ?? process.env.BETTER_AUTH_URL ?? 'http://localhost:3000').replace(/\/$/, '')
  return `${base}${path.startsWith('/') ? path : `/${path}`}`
}

export type NotifyArgs = {
  userId: string
  kind: NotificationKind
  /** Unique per user, e.g. `sunday-replan:plan6:w12`. */
  dedupeKey: string
  subject: string
  /** Plain-text body. A link to `href` is appended. */
  text: string
  /** Optional HTML body; keep it simple (no external CSS, inline styles only). */
  html?: string
  /** In-app path the email links to, e.g. `/plan?week=12`. */
  href: string
}

export type NotifyResult = 'sent' | 'duplicate' | 'opted_out' | 'no_email' | 'failed'

export async function notify(args: NotifyArgs): Promise<NotifyResult> {
  const db = useDb()
  const prefs = await getNotificationPrefs(args.userId)
  if (!prefs[PREF_FOR[args.kind]]) return 'opted_out'

  const u = await db.query.user.findFirst({
    where: eq(schema.user.id, args.userId),
    columns: { email: true },
  })
  if (!u?.email) return 'no_email'

  // Claim the dedupe key first; a concurrent or repeated run gets nothing back.
  const claimed = await db
    .insert(schema.notificationLog)
    .values({
      userId: args.userId,
      kind: args.kind,
      dedupeKey: args.dedupeKey,
      channel: 'email',
      payload: { title: args.subject, href: args.href },
    })
    .onConflictDoNothing()
    .returning({ id: schema.notificationLog.id })
  if (!claimed.length) return 'duplicate'

  const link = appUrl(args.href)
  try {
    await sendMail({
      to: u.email,
      subject: args.subject,
      text: `${args.text}\n\n${link}\n\nYou can turn these emails off in Settings.`,
      html: args.html,
    })
    return 'sent'
  } catch (err) {
    // Release the key so the next run retries.
    await db.delete(schema.notificationLog).where(eq(schema.notificationLog.id, claimed[0]!.id))
    console.error('[notify] send failed', args.kind, args.userId, err)
    return 'failed'
  }
}
