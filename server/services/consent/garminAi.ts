import { and, desc, eq, isNull, sql } from 'drizzle-orm'
import { useDb, schema } from '../../db/client'
import { intervalsIsPrimary } from '../garmin/project'
import {
  AI_CONSENT_REQUIRED_CODE,
  AI_CONSENT_REQUIRED_MESSAGE,
  GARMIN_AI_CONSENT_VERSION,
  aiDataPolicy,
  type AiDataPolicy,
  type ApiAiConsent,
} from '~~/shared/consent'

/**
 * Consent for AI processing of Garmin data (Garmin agreement §15.10).
 *
 * - `loadAiDataPolicy`: what AI may read for this athlete. `createCoachData`
 *   drops Garmin-sourced rows when `useGarminData` is false, so the coach, MCP,
 *   debriefs and week fills never see them.
 * - `assertAiAvailable`: the feature gate. Only Garmin-primary athletes without
 *   consent are blocked (they have nothing else to coach from).
 */

const C = schema.userConsents

export type GarminAiConsent = { granted: boolean; grantedAt: Date | null }

export async function getGarminAiConsent(userId: string): Promise<GarminAiConsent> {
  const [row] = await useDb()
    .select({ grantedAt: C.grantedAt })
    .from(C)
    .where(and(eq(C.userId, userId), eq(C.kind, 'garmin_ai'), eq(C.policyVersion, GARMIN_AI_CONSENT_VERSION), isNull(C.withdrawnAt)))
    .orderBy(desc(C.grantedAt))
    .limit(1)
  return { granted: !!row, grantedAt: row?.grantedAt ?? null }
}

/** Grant (a new evidence row, unless one is already active) or withdraw (stamp every active row). */
export async function setGarminAiConsent(
  userId: string,
  granted: boolean,
  source: 'garmin_connect' | 'settings' | 'prompt',
): Promise<GarminAiConsent> {
  const db = useDb()
  if (granted) {
    const current = await getGarminAiConsent(userId)
    if (current.granted) return current
    const [row] = await db
      .insert(C)
      .values({ userId, kind: 'garmin_ai', policyVersion: GARMIN_AI_CONSENT_VERSION, source })
      .returning({ grantedAt: C.grantedAt })
    return { granted: true, grantedAt: row!.grantedAt }
  }
  await db
    .update(C)
    .set({ withdrawnAt: new Date() })
    .where(and(eq(C.userId, userId), eq(C.kind, 'garmin_ai'), isNull(C.withdrawnAt)))
  return { granted: false, grantedAt: null }
}

/** Garmin direct data of any kind: a connection (current or past), synced activities or days, or an imported export. */
export async function hasGarminData(userId: string): Promise<boolean> {
  const { rows } = await useDb().execute<{ has: boolean }>(sql`
    select exists (select 1 from ${schema.garminConfig} where ${schema.garminConfig.userId} = ${userId})
        or exists (select 1 from ${schema.garminActivities} where ${schema.garminActivities.userId} = ${userId})
        or exists (select 1 from ${schema.garminDaily} where ${schema.garminDaily.userId} = ${userId}) as has
  `)
  return !!rows[0]?.has
}

export async function loadAiDataPolicy(userId: string): Promise<AiDataPolicy> {
  const has = await hasGarminData(userId)
  if (!has) return aiDataPolicy({ hasGarminData: false, garminConsent: false, intervalsPrimary: true })
  const [consent, intervalsPrimary] = await Promise.all([getGarminAiConsent(userId), intervalsIsPrimary(userId)])
  return aiDataPolicy({ hasGarminData: true, garminConsent: consent.granted, intervalsPrimary })
}

/** 403 with `data.code = 'garmin_ai_consent'` when no AI feature may run for this athlete. */
export async function assertAiAvailable(userId: string): Promise<AiDataPolicy> {
  const policy = await loadAiDataPolicy(userId)
  if (!policy.aiAvailable) {
    throw createError({ statusCode: 403, statusMessage: AI_CONSENT_REQUIRED_MESSAGE, data: { code: AI_CONSENT_REQUIRED_CODE } })
  }
  return policy
}

export async function apiAiConsent(userId: string): Promise<ApiAiConsent> {
  const [consent, policy] = await Promise.all([getGarminAiConsent(userId), loadAiDataPolicy(userId)])
  return {
    garmin: {
      required: policy.hasGarminData,
      granted: consent.granted,
      grantedAt: consent.grantedAt?.toISOString() ?? null,
      version: GARMIN_AI_CONSENT_VERSION,
    },
    aiAvailable: policy.aiAvailable,
  }
}
