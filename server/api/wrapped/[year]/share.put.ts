import { z } from 'zod'
import { requireAuth } from '../../../utils/require-auth'
import { parseYear, setShare, toApiWrapped } from '../../../services/wrapped/service'
import { SHARE_SECTIONS, type ApiWrapped } from '~~/shared/schemas/wrapped'

const Body = z.object({
  enabled: z.boolean(),
  options: z.object(Object.fromEntries(SHARE_SECTIONS.map((s) => [s, z.boolean().optional()]))).partial().optional(),
})

/** Turn the public link on (creates the token) or off (revokes it); `options` = which sections the public page shows. */
export default defineEventHandler(async (event): Promise<ApiWrapped> => {
  const user = requireAuth(event)
  const year = parseYear(getRouterParam(event, 'year'))
  const parsed = Body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid body' })
  const row = await setShare(user.id, year, parsed.data.enabled, parsed.data.options as Record<string, boolean> | undefined)
  return toApiWrapped(row, user.name)
})
