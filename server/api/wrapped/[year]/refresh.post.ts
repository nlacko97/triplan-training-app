import { requireAuth } from '../../../utils/require-auth'
import { getOrBuildRecap, parseYear, toApiWrapped } from '../../../services/wrapped/service'
import type { ApiWrapped } from '~~/shared/schemas/wrapped'

/** Recompute the recap now (the "Update" button); a shared recap stays frozen at the new numbers. */
export default defineEventHandler(async (event): Promise<ApiWrapped> => {
  const user = requireAuth(event)
  const year = parseYear(getRouterParam(event, 'year'))
  return toApiWrapped(await getOrBuildRecap(user.id, year, { force: true }), user.name)
})
