import { requireAuth } from '../../../../utils/require-auth'
import { parseIdParam } from '../../../../utils/plan'
import { discardWeekDraft } from '../../../../services/plan/weekDraft'

/** Discard a week draft. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'id'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid draft id' })
  await discardWeekDraft(user.id, id)
  return { ok: true }
})
