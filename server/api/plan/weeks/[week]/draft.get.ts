import { requireAuth } from '../../../../utils/require-auth'
import { parseIdParam } from '../../../../utils/plan'
import { latestWeekDraft } from '../../../../services/plan/weekDraft'

/** The open (not yet accepted) draft for a week of the active plan, or null. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const week = parseIdParam(getRouterParam(event, 'week'))
  if (!week) throw createError({ statusCode: 400, statusMessage: 'Invalid week number' })
  return { draft: await latestWeekDraft(user.id, week) }
})
