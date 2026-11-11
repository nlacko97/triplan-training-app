import webpush from 'web-push'
import { and, eq, inArray } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'

/**
 * Web push: the second channel of `notify()` (send.ts), plus the plumbing the
 * Settings page uses to subscribe a device and send itself a test.
 *
 * VAPID keys come from VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY / VAPID_SUBJECT
 * (`npx web-push generate-vapid-keys`). Without them push is off and every
 * call here is a quiet no-op, so email keeps working.
 *
 * iOS only delivers web push to an app added to the Home Screen (16.4+), and
 * only over HTTPS. The service worker (public/sw.js) shows the notification
 * and opens `href` on tap.
 */

/** What the service worker receives. Keep it small: push payloads cap at ~4 KB. */
export type PushPayload = {
  title: string
  body: string
  /** In-app path opened on tap, e.g. `/plan`. */
  href: string
  /** Same tag = the newer notification replaces the older one on the device. */
  tag?: string
}

export type PushSubscriptionInput = {
  endpoint: string
  keys: { p256dh: string; auth: string }
}

let configured: boolean | null = null

export function pushPublicKey(): string | null {
  return process.env.VAPID_PUBLIC_KEY || null
}

function ensureConfigured(): boolean {
  if (configured !== null) return configured
  const pub = process.env.VAPID_PUBLIC_KEY
  const priv = process.env.VAPID_PRIVATE_KEY
  if (!pub || !priv) {
    configured = false
    return false
  }
  webpush.setVapidDetails(process.env.VAPID_SUBJECT || 'mailto:push@triplan.app', pub, priv)
  configured = true
  return true
}

export function pushEnabled(): boolean {
  return ensureConfigured()
}

/** "iPhone · Safari" from a user agent: enough to tell devices apart in Settings. */
export function deviceLabelFrom(ua: string | null | undefined): string | null {
  if (!ua) return null
  const device = /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad' : /Android/.test(ua) ? 'Android' : /Macintosh/.test(ua) ? 'Mac' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : 'Device'
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) || /CriOS/.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : null
  return browser ? `${device} · ${browser}` : device
}

/** Store (or re-own) a device subscription. The endpoint is unique per browser install. */
export async function saveSubscription(userId: string, sub: PushSubscriptionInput, deviceLabel: string | null): Promise<void> {
  await useDb()
    .insert(schema.pushSubscriptions)
    .values({ userId, endpoint: sub.endpoint, p256dh: sub.keys.p256dh, auth: sub.keys.auth, deviceLabel })
    .onConflictDoUpdate({
      target: schema.pushSubscriptions.endpoint,
      set: { userId, p256dh: sub.keys.p256dh, auth: sub.keys.auth, deviceLabel },
    })
}

export async function removeSubscription(userId: string, endpoint: string): Promise<void> {
  await useDb()
    .delete(schema.pushSubscriptions)
    .where(and(eq(schema.pushSubscriptions.userId, userId), eq(schema.pushSubscriptions.endpoint, endpoint)))
}

export async function listSubscriptions(userId: string) {
  return useDb().query.pushSubscriptions.findMany({
    where: eq(schema.pushSubscriptions.userId, userId),
    columns: { id: true, endpoint: true, deviceLabel: true, createdAt: true, lastSentAt: true },
  })
}

export type PushResult = { devices: number; delivered: number; removed: number }

/**
 * Send to every device the athlete subscribed. Endpoints the push service
 * reports as gone (404 / 410) are deleted; other failures are logged and kept.
 */
export async function sendPush(userId: string, payload: PushPayload): Promise<PushResult> {
  if (!ensureConfigured()) return { devices: 0, delivered: 0, removed: 0 }
  const db = useDb()
  const subs = await db.query.pushSubscriptions.findMany({ where: eq(schema.pushSubscriptions.userId, userId) })
  if (!subs.length) return { devices: 0, delivered: 0, removed: 0 }

  const body = JSON.stringify({
    title: payload.title.slice(0, 120),
    body: payload.body.slice(0, 240),
    href: payload.href,
    tag: payload.tag,
  })
  const gone: number[] = []
  const ok: number[] = []
  await Promise.all(
    subs.map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, body, { TTL: 6 * 3600, urgency: 'normal' })
        ok.push(s.id)
      } catch (err) {
        const code = (err as { statusCode?: number }).statusCode
        if (code === 404 || code === 410) gone.push(s.id)
        else console.error('[push] send failed', userId, s.deviceLabel, code ?? err)
      }
    }),
  )
  if (gone.length) await db.delete(schema.pushSubscriptions).where(inArray(schema.pushSubscriptions.id, gone))
  if (ok.length) await db.update(schema.pushSubscriptions).set({ lastSentAt: new Date() }).where(inArray(schema.pushSubscriptions.id, ok))
  return { devices: subs.length, delivered: ok.length, removed: gone.length }
}
