import { eq, count } from 'drizzle-orm'
import { requireAuth } from '../../utils/require-auth'
import { useDb, schema } from '../../db/client'
import { deriveZones } from '~~/shared/schemas/zones'
import type { OnboardingState } from '~~/shared/schemas/onboarding'
import type { AthleteProfileInput } from '~~/shared/schemas/profile'
import type { AthleteMetricsInput } from '~~/shared/schemas/metrics'

/**
 * Aggregated view of the user's onboarding progress. Drives the wizard's step
 * indicator and the dashboard's "complete your profile" banner.
 */
export default defineEventHandler(async (event): Promise<OnboardingState> => {
  const user = requireAuth(event)
  const db = useDb()

  const [profileRow, metricsRow, userRow, racesCount] = await Promise.all([
    db.query.athleteProfiles.findFirst({
      where: eq(schema.athleteProfiles.userId, user.id),
    }),
    db.query.athleteMetrics.findFirst({
      where: eq(schema.athleteMetrics.userId, user.id),
    }),
    db.query.user.findFirst({
      where: eq(schema.user.id, user.id),
      columns: { onboardingCompletedAt: true },
    }),
    db.select({ n: count() }).from(schema.races).where(eq(schema.races.userId, user.id)),
  ])

  const profile = (profileRow?.payload ?? {}) as AthleteProfileInput
  const metrics = (metricsRow?.payload ?? {}) as AthleteMetricsInput

  return {
    completedAt: userRow?.onboardingCompletedAt
      ? userRow.onboardingCompletedAt.toISOString()
      : null,
    profile: {
      saved: !!profileRow,
      data: profile,
    },
    metrics: {
      saved: !!metricsRow,
      data: metrics,
      zones: deriveZones(metrics),
    },
    races: {
      count: racesCount[0]?.n ?? 0,
    },
  }
})
