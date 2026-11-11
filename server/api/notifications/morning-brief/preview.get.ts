import { requireAuth } from '../../../utils/require-auth'
import { runMorningBriefForUser } from '../../../services/morningBrief/run'

/** GET /api/notifications/morning-brief/preview: today's brief as it would be sent now (nothing is sent). */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const r = await runMorningBriefForUser(user.id, { force: true, dryRun: true })
  const b = r.brief!
  return { subject: b.subject, preheader: b.preheader, html: b.html, watch: b.watch }
})
