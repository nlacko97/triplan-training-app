import { randomBytes } from 'node:crypto'
import { and, eq, gt, isNull } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { appUrl } from '../notifications/send'
import { isSignupAllowed } from '../../utils/signup-allowlist'
import { afterFriendshipPairing } from '../pairing/hooks'
import { ensureAccepted, findFriendship, firstName, getPeople, requestFriend } from './friendships'
import type { ApiInvite, ApiInviteInfo } from '~~/shared/friends'

/**
 * Friend invite links (`/invite/<code>`).
 * - A code with an email is single-use and also lets that address sign up
 *   while sign-up is invite-only. A code without one is multi-use until it
 *   expires (14 days).
 * - Redeeming creates an ACCEPTED friendship: opening the link counts as
 *   consent from the inviter (who made it) and the redeemer (who opened it).
 */

export const INVITE_TTL_DAYS = 14
const DAY_MS = 86_400_000

/** ≥ 12 url-safe random chars (16 here: 96 bits). */
export function newInviteCode(): string {
  return randomBytes(12).toString('base64url')
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

/** Pure: is an invite row currently redeemable? */
export function inviteState(
  row: { expiresAt: Date; email: string | null; usedBy: string | null },
  now: Date = new Date(),
): 'ok' | 'expired' | 'used' {
  if (row.expiresAt.getTime() <= now.getTime()) return 'expired'
  if (row.email && row.usedBy) return 'used'
  return 'ok'
}

/**
 * Sign-up rule: the env allow-list OR an unexpired, unused invite for that
 * email. Pure so it is unit-tested; the auth hook feeds it both inputs.
 */
export function signupPermitted(email: string, allowlist: string[], invited: boolean): boolean {
  return isSignupAllowed(email, allowlist) || invited
}

export async function createInvite(inviterId: string, email?: string | null): Promise<ApiInvite> {
  const code = newInviteCode()
  await useDb()
    .insert(schema.friendInvites)
    .values({
      inviterId,
      code,
      email: email ? normalizeEmail(email) : null,
      expiresAt: new Date(Date.now() + INVITE_TTL_DAYS * DAY_MS),
    })
  return { code, url: appUrl(`/invite/${code}`) }
}

/** True for an unexpired, unused invite addressed to this email. */
export async function isInvitedEmail(email: string): Promise<boolean> {
  const row = await useDb().query.friendInvites.findFirst({
    where: and(
      eq(schema.friendInvites.email, normalizeEmail(email)),
      isNull(schema.friendInvites.usedBy),
      gt(schema.friendInvites.expiresAt, new Date()),
    ),
    columns: { id: true },
  })
  return !!row
}

/** Public info for the invite page: first name + avatar only, never an email. */
export async function inviteInfo(code: string, viewerId: string | null): Promise<ApiInviteInfo> {
  const row = await useDb().query.friendInvites.findFirst({ where: eq(schema.friendInvites.code, code) })
  if (!row || inviteState(row) !== 'ok') return { valid: false, inviter: null }
  const inviter = (await getPeople([row.inviterId])).get(row.inviterId)
  if (!inviter) return { valid: false, inviter: null }
  let relation: ApiInviteInfo['relation'] = null
  if (viewerId) {
    if (viewerId === row.inviterId) relation = 'self'
    else {
      relation = (await findFriendship(viewerId, row.inviterId))?.status === 'accepted' ? 'friends' : null
    }
  }
  return { valid: true, inviter: { firstName: firstName(inviter.name), image: inviter.image }, relation }
}

export type RedeemResult = { friendshipId: number; inviterId: string; alreadyFriends: boolean }

export async function redeemInvite(code: string, userId: string): Promise<RedeemResult> {
  const db = useDb()
  const row = await db.query.friendInvites.findFirst({ where: eq(schema.friendInvites.code, code) })
  if (!row) throw createError({ statusCode: 404, statusMessage: 'This invite link is not valid.' })
  const state = inviteState(row)
  if (state === 'expired') throw createError({ statusCode: 410, statusMessage: 'This invite link has expired.' })
  if (state === 'used') throw createError({ statusCode: 410, statusMessage: 'This invite link was already used.' })
  if (row.inviterId === userId) throw createError({ statusCode: 400, statusMessage: "That's your own invite link." })

  if (row.email) {
    // Single-use: claim it atomically so two clicks can't both win.
    const claimed = await db
      .update(schema.friendInvites)
      .set({ usedBy: userId, usedAt: new Date() })
      .where(and(eq(schema.friendInvites.id, row.id), isNull(schema.friendInvites.usedBy)))
      .returning({ id: schema.friendInvites.id })
    if (!claimed.length) throw createError({ statusCode: 410, statusMessage: 'This invite link was already used.' })
  }
  const { row: f, wasAccepted } = await ensureAccepted(row.inviterId, userId)
  if (!wasAccepted) afterFriendshipPairing(row.inviterId, userId)
  return { friendshipId: f.id, inviterId: row.inviterId, alreadyFriends: wasAccepted }
}

/**
 * Create an invite and, when the email belongs to an existing user, a pending
 * friend request too. The returned value is the same either way, so the
 * response never reveals whether an address has an account.
 */
export async function createInviteWithRequest(inviterId: string, email?: string | null): Promise<ApiInvite> {
  const invite = await createInvite(inviterId, email)
  if (email) {
    const u = await useDb().query.user.findFirst({
      where: eq(schema.user.email, normalizeEmail(email)),
      columns: { id: true },
    })
    if (u && u.id !== inviterId) await requestFriend(inviterId, u.id)
  }
  return invite
}
