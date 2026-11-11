import { requireAuth } from '../../../utils/require-auth'
import { parseIdParam } from '../../../utils/plan'
import { ownRouteShape } from '../../../services/friends/route'
import type { RouteShape } from '~~/shared/routeShape'

/** The shape of MY OWN activity's route (no coordinates), for timeline route art. Owner only. */
export default defineEventHandler(async (event): Promise<{ shape: RouteShape | null }> => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'workoutId'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid id' })
  setHeader(event, 'cache-control', 'private, max-age=3600')
  return { shape: await ownRouteShape(user.id, id) }
})
