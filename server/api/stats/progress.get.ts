import { requireAuth } from '../../utils/require-auth'
import { buildInsightsContext } from '../../services/insights/builder'

/**
 * Stats supporting Phase 6:
 *  - per-race CTL trajectory with projection to race day
 *  - weekly adherence (planned vs actual)
 *  - sport balance shares
 *  - readiness trend
 *
 * Heavy data lives in buildInsightsContext so the AI insights endpoint and
 * the stats UI consume the same source of truth.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const context = await buildInsightsContext(user.id)
  return {
    todayIso: context.todayIso,
    raceProgress: context.raceProgress,
    weeklyAdherence: context.weeklyAdherence,
    sportBalance: context.sportBalance,
    readinessTrend: context.readinessTrend,
    readinessNow: context.readinessNow,
    formNow: context.formNow,
    trainingStatus: context.trainingStatus,
  }
})
