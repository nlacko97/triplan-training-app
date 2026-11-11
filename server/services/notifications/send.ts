import { and, eq, gte } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { sendMail } from '../../utils/mailer'
import { loadAthleteTimezone } from '../../utils/athlete-tz'
import { sendPush } from './push'
import { DAILY_PUSH_CAP, inQuietHours, localMinutesOf } from './rules'

/**
 * Shared notification helper (Sunday re-plan, Friends, morning brief and the
 * push-only nudges of notifications v2, docs/plans/notifications-v2.md).
 *
 * - Respects `notification_prefs` (no row = defaults).
 * - Dedupes on (userId, dedupeKey): the second call with the same key is a
 *   no-op, so scheduled jobs can safely re-run.
 * - Channels per kind (`KINDS`): email kinds go by email (Resend / SMTP
 *   through `sendMail`) plus web push to every subscribed device; push-only
 *   kinds go to devices only. A send counts as done when any channel got through.
 * - Quiet hours (22:00–06:30 athlete-local): email kinds still email but skip
 *   the phone; push-only kinds are not sent and not claimed, so the next
 *   scheduled pass retries them after 06:30 (if they're still fresh).
 * - Daily cap: at most DAILY_PUSH_CAP push-only nudges per local day.
 */

export type NotificationKind =
  | 'sunday_replan'
  | 'friend_request'
  | 'shared_session_invite'
  | 'morning_brief'
  | 'feel_prompt'
  | 'threshold_change'
  | 'watch_check'
  | 'readiness_drop'

type PrefSwitch = 'sundayReplan' | 'friendEmail' | 'morningBrief' | 'pushFeelPrompt' | 'pushThresholds' | 'pushWatchCheck' | 'pushReadiness'

type KindConfig = {
  pref: PrefSwitch
  channel: 'email' | 'push'
  /** Push in quiet hours anyway (the athlete picked the morning brief's hour). */
  ignoreQuiet?: boolean
}

export const KINDS: Record<NotificationKind, KindConfig> = {
  sunday_replan: { pref: 'sundayReplan', channel: 'email' },
  friend_request: { pref: 'friendEmail', channel: 'email' },
  shared_session_invite: { pref: 'friendEmail', channel: 'email' },
  morning_brief: { pref: 'morningBrief', channel: 'email', ignoreQuiet: true },
  feel_prompt: { pref: 'pushFeelPrompt', channel: 'push' },
  threshold_change: { pref: 'pushThresholds', channel: 'push' },
  watch_check: { pref: 'pushWatchCheck', channel: 'push' },
  readiness_drop: { pref: 'pushReadiness', channel: 'push' },
}

export const PUSH_ONLY_KINDS = (Object.keys(KINDS) as NotificationKind[]).filter((k) => KINDS[k].channel === 'push')

export type Prefs = {
  sundayReplan: boolean
  friendEmail: boolean
  morningBrief: boolean
  /** Latest local hour (5–10) the morning brief goes out. */
  morningBriefHour: number
  pushFeelPrompt: boolean
  pushThresholds: boolean
  pushWatchCheck: boolean
  pushReadiness: boolean
}

/**
 * No row = these. The morning brief is opt-in: a daily email nobody asked for
 * is spam. The push-only nudges default on: they only reach a phone the
 * athlete turned notifications on for.
 */
export const DEFAULT_PREFS: Readonly<Prefs> = {
  sundayReplan: true,
  friendEmail: true,
  morningBrief: false,
  morningBriefHour: 7,
  pushFeelPrompt: true,
  pushThresholds: true,
  pushWatchCheck: true,
  pushReadiness: true,
}

export const MORNING_BRIEF_HOURS = [5, 6, 7, 8, 9, 10] as const

export async function getNotificationPrefs(userId: string): Promise<Prefs> {
  const row = await useDb().query.notificationPrefs.findFirst({
    where: eq(schema.notificationPrefs.userId, userId),
  })
  return row
    ? {
        sundayReplan: row.sundayReplan,
        friendEmail: row.friendEmail,
        morningBrief: row.morningBrief,
        morningBriefHour: row.morningBriefHour,
        pushFeelPrompt: row.pushFeelPrompt,
        pushThresholds: row.pushThresholds,
        pushWatchCheck: row.pushWatchCheck,
        pushReadiness: row.pushReadiness,
      }
    : { ...DEFAULT_PREFS }
}

export async function setNotificationPrefs(userId: string, patch: Partial<Prefs>): Promise<Prefs> {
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
  /** Skip the dedupe claim (the "send me one now" test button). The pref still applies unless `ignorePrefs`. */
  force?: boolean
  ignorePrefs?: boolean
  /** Footer line for the plain-text body. */
  footer?: string
  /** Phone notification text. Defaults to the subject + the first line of `text`. */
  push?: { title: string; body: string }
  /** Extra facts kept on the log row (e.g. the brief's readiness light), for later checks. */
  meta?: Record<string, unknown>
  /** Device tag: a newer push with the same tag replaces the older one. Defaults to the kind. */
  tag?: string
  /** Clock override for scripts and tests (quiet hours, daily cap). */
  now?: Date
}

/** First sentence-ish line of a plain-text email, for the push body. */
export function pushBodyFrom(text: string): string {
  const line = text.split('\n').map((l) => l.trim()).find((l) => l.length > 0) ?? ''
  return line.length > 160 ? `${line.slice(0, 157)}…` : line
}

export type NotifyResult = 'sent' | 'duplicate' | 'opted_out' | 'no_email' | 'failed' | 'quiet' | 'capped'

/** Push-only nudges already sent since the athlete's local midnight. */
async function pushNudgesToday(userId: string, now: Date, tz: string): Promise<number> {
  const since = new Date(now.getTime() - localMinutesOf(now, tz) * 60_000 - now.getUTCSeconds() * 1000)
  const rows = await useDb()
    .select({ id: schema.notificationLog.id })
    .from(schema.notificationLog)
    .where(
      and(
        eq(schema.notificationLog.userId, userId),
        eq(schema.notificationLog.channel, 'push'),
        gte(schema.notificationLog.sentAt, since),
      ),
    )
  return rows.length
}

export async function notify(args: NotifyArgs): Promise<NotifyResult> {
  const db = useDb()
  const cfg = KINDS[args.kind]
  const prefs = await getNotificationPrefs(args.userId)
  if (!args.ignorePrefs && !prefs[cfg.pref]) return 'opted_out'

  const now = args.now ?? new Date()
  const tz = await loadAthleteTimezone(args.userId)
  const quiet = !cfg.ignoreQuiet && !args.force && inQuietHours(localMinutesOf(now, tz))

  let email: string | null = null
  if (cfg.channel === 'email') {
    const u = await db.query.user.findFirst({
      where: eq(schema.user.id, args.userId),
      columns: { email: true },
    })
    if (!u?.email) return 'no_email'
    email = u.email
  } else {
    // Push-only: hold through the night (not claimed, the next pass retries) and cap the day.
    if (quiet) return 'quiet'
    if (!args.force && (await pushNudgesToday(args.userId, now, tz)) >= DAILY_PUSH_CAP) return 'capped'
  }

  // Claim the dedupe key first; a concurrent or repeated run gets nothing back.
  // A forced send (test button) logs under a unique key so the real one still goes out.
  const dedupeKey = args.force ? `${args.dedupeKey}:test:${Date.now()}` : args.dedupeKey
  const claimed = await db
    .insert(schema.notificationLog)
    .values({
      userId: args.userId,
      kind: args.kind,
      dedupeKey,
      channel: cfg.channel,
      payload: { title: args.push?.title ?? args.subject, href: args.href, ...(args.meta ?? {}) },
      sentAt: now,
    })
    .onConflictDoNothing()
    .returning({ id: schema.notificationLog.id })
  if (!claimed.length) return 'duplicate'

  const link = appUrl(args.href)
  const [mail, push] = await Promise.all([
    email
      ? sendMail({
          to: email,
          subject: args.subject,
          text: `${args.text}\n\n${link}\n\n${args.footer ?? 'You can turn these emails off in Settings.'}`,
          html: args.html,
        }).then(
          () => true,
          (err: unknown) => {
            console.error('[notify] email failed', args.kind, args.userId, err)
            return false
          },
        )
      : Promise.resolve(false),
    quiet
      ? Promise.resolve({ devices: 0, delivered: 0, removed: 0 })
      : sendPush(args.userId, {
          title: args.push?.title ?? args.subject,
          body: args.push?.body ?? pushBodyFrom(args.text),
          href: args.href,
          tag: args.tag ?? args.kind,
        }).catch((err: unknown) => {
          console.error('[notify] push failed', args.kind, args.userId, err)
          return { devices: 0, delivered: 0, removed: 0 }
        }),
  ])
  if (mail || push.delivered > 0) return 'sent'
  // Nothing got through: release the key so the next run retries.
  await db.delete(schema.notificationLog).where(eq(schema.notificationLog.id, claimed[0]!.id))
  return 'failed'
}
