import { requireAuth } from '../../../utils/require-auth'
import { latestImportJob } from '../../../services/garmin/exportImport'

export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const job = await latestImportJob(user.id)
  if (!job) return { job: null }
  return { job: { id: job.id, status: job.status, startedAt: job.startedAt, finishedAt: job.finishedAt, error: job.error, stats: job.stats } }
})
