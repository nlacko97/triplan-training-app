import { requireAuth } from '../../utils/require-auth'
import { localTodayIso } from '../../utils/date-tz'
import { exportUserData } from '../../services/account/export'

/** "Download my data": everything TriPlan holds for the signed-in user, as a JSON file. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const data = await exportUserData(user.id)
  setHeader(event, 'Content-Type', 'application/json; charset=utf-8')
  setHeader(event, 'Content-Disposition', `attachment; filename="triplan-export-${localTodayIso(user.timezone ?? 'UTC')}.json"`)
  setHeader(event, 'Cache-Control', 'no-store')
  return JSON.stringify(data)
})
