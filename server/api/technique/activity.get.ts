import { z } from 'zod'
import { requireAuth } from '../../utils/require-auth'
import { buildActivityForm } from '../../services/technique/load'
import type { ActivityFormResponse } from '../../../shared/technique'

const querySchema = z.object({ externalId: z.string().min(1).max(64) })

/** Form card for one run. 404 when the activity isn't a run of the caller's. */
export default defineEventHandler(async (event): Promise<ActivityFormResponse> => {
  const user = requireAuth(event)
  const parsed = querySchema.safeParse(getQuery(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid query' })
  const res = await buildActivityForm(user.id, parsed.data.externalId)
  if (!res) throw createError({ statusCode: 404, statusMessage: 'Run not found' })
  return res
})
