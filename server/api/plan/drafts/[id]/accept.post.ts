import { z } from 'zod'
import { requireAuth } from '../../../../utils/require-auth'
import { parseIdParam } from '../../../../utils/plan'
import { acceptWeekDraft } from '../../../../services/plan/weekDraft'

const bodySchema = z.object({ push: z.boolean().optional() })

/**
 * Accept a week draft: its sessions replace that week in the active plan.
 * `push: true` also sends every session to intervals.icu (→ Garmin).
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'id'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid draft id' })
  const parsed = bodySchema.safeParse((await readBody(event)) ?? {})
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid body' })
  return acceptWeekDraft(user.id, id, { push: parsed.data.push ?? false })
})
