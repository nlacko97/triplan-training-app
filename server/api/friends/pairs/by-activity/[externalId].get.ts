import { z } from 'zod'
import { requireAuth } from '../../../../utils/require-auth'
import { activityPartners } from '../../../../services/pairing/partners'
import type { ApiActivityPartners } from '~~/shared/friends'

const params = z.object({ externalId: z.string().min(1).max(80) })

/** Who I trained with on MY activity, plus their shared stats at their share level. */
export default defineEventHandler(async (event): Promise<ApiActivityPartners> => {
  const user = requireAuth(event)
  const p = params.safeParse({ externalId: getRouterParam(event, 'externalId') })
  if (!p.success) throw createError({ statusCode: 400, statusMessage: 'Invalid activity id' })
  return activityPartners(user.id, p.data.externalId)
})
