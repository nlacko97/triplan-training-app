import { getPublicRecap } from '../../../services/wrapped/service'
import type { ApiPublicWrapped } from '~~/shared/schemas/wrapped'

/** Public, no auth: the shared sections of a recap. 404 once the link is revoked. */
export default defineEventHandler(async (event): Promise<ApiPublicWrapped> => {
  const recap = await getPublicRecap(getRouterParam(event, 'token') ?? '')
  if (!recap) throw createError({ statusCode: 404, statusMessage: 'Not found' })
  setResponseHeader(event, 'Cache-Control', 'private, no-store')
  setResponseHeader(event, 'X-Robots-Tag', 'noindex')
  return recap
})
