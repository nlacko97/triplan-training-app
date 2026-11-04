import { requireAuth } from '../../../utils/require-auth'
import { GarminImportInProgressError, processGarminImport, startGarminImportJob } from '../../../services/garmin/exportImport'

/** Starts the heavy part (load, duplicates, projection, thresholds) in the background; poll /status. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  let job
  try {
    job = await startGarminImportJob(user.id)
  } catch (err) {
    if (err instanceof GarminImportInProgressError) throw createError({ statusCode: 409, statusMessage: err.message })
    throw err
  }
  // Fire and forget: the job row carries progress and the outcome.
  void processGarminImport(user.id, job.id).catch((err) => console.error(`[garmin-import] ${user.id} failed:`, err))
  return { ok: true, jobId: job.id }
})
