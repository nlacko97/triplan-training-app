import { z } from 'zod'
import { requireAuth } from '../../utils/require-auth'
import { loadWeekForm } from '../../services/plan/weekForm'

const query = z.object({ weekStart: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) })

/** Seed + per-day load for the week board's form strip (see services/plan/weekForm.ts). */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const parsed = query.safeParse(getQuery(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'weekStart (YYYY-MM-DD) is required' })
  return loadWeekForm(user.id, parsed.data.weekStart)
})
