import { requireAuth } from '../../utils/require-auth'
import { loadCurves } from '../../services/progress/curves'
import type { CurvesResponse } from '~~/shared/progress'

/** Power + pace curves through time (season / last season / all time + month heatmap). Owner-only. */
export default defineEventHandler(async (event): Promise<CurvesResponse> => {
  const user = requireAuth(event)
  return loadCurves(user.id)
})
