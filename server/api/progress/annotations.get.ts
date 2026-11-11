import { z } from 'zod'
import { requireAuth } from '../../utils/require-auth'
import { loadAnnotations } from '../../services/progress/load'
import type { AnnotationsResponse } from '~~/shared/progress'

/** Annotation layer for one window (races, tests, threshold changes, notes, phases). Owner-only. */
const q = z.object({ from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })

export default defineEventHandler(async (event): Promise<AnnotationsResponse> => {
  const user = requireAuth(event)
  const parsed = q.safeParse(getQuery(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'from and to (YYYY-MM-DD) are required' })
  return loadAnnotations(user.id, parsed.data)
})
