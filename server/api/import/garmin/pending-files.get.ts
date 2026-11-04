import { requireAuth } from '../../../utils/require-auth'
import { pendingFitStarts } from '../../../services/garmin/exportImport'

/** Activities still waiting for a recording file, as start instants. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  return { items: await pendingFitStarts(user.id) }
})
