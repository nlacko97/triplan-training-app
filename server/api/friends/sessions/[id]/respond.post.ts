import { z } from 'zod'
import { requireAuth } from '../../../../utils/require-auth'
import { parseIdParam } from '../../../../utils/plan'
import { respondSharedSession } from '../../../../services/friends/sharedSessions'

const body = z.object({ accept: z.boolean() })

/** Accept or decline a shared-session invite. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'id'))
  const parsed = body.safeParse(await readBody(event))
  if (!id || !parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid request' })
  return respondSharedSession(user.id, id, parsed.data.accept)
})
