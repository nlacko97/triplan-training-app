import { z } from 'zod'
import { requireAuth } from '../../utils/require-auth'
import { buildTechnique } from '../../services/technique/load'
import type { TechniqueResponse } from '../../../shared/technique'

const querySchema = z.object({ days: z.coerce.number().int().min(30).max(1100).default(365) })

/** Run dynamics, swim stroke economy, bike efficiency, Garmin training effect and sweat. */
export default defineEventHandler(async (event): Promise<TechniqueResponse> => {
  const user = requireAuth(event)
  const parsed = querySchema.safeParse(getQuery(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid query' })
  return buildTechnique(user.id, parsed.data.days)
})
