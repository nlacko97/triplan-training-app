import { requireAuth } from '../../../utils/require-auth'
import { getOrBuildRecap, parseYear, toApiWrapped } from '../../../services/wrapped/service'
import type { ApiWrapped } from '~~/shared/schemas/wrapped'

/** The signed-in athlete's Season Wrapped for a year (built on first request). */
export default defineEventHandler(async (event): Promise<ApiWrapped> => {
  const user = requireAuth(event)
  const year = parseYear(getRouterParam(event, 'year'))
  return toApiWrapped(await getOrBuildRecap(user.id, year), user.name)
})
