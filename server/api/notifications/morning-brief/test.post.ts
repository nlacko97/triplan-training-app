import { requireAuth } from '../../../utils/require-auth'
import { runMorningBriefForUser } from '../../../services/morningBrief/run'

/**
 * POST /api/notifications/morning-brief/test: send today's brief now, to the
 * athlete's own address, whatever the time and even if today's already went.
 * The real one still goes out as usual.
 */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const r = await runMorningBriefForUser(user.id, { force: true })
  if (r.status !== 'sent') throw createError({ statusCode: 502, statusMessage: 'Could not send the brief. Try again in a minute.' })
  return { status: r.status, subject: r.brief?.subject ?? null }
})
