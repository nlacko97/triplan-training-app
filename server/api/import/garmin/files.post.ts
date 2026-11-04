import { requireAuth } from '../../../utils/require-auth'
import { importFitFiles, MAX_FIT_BYTES } from '../../../services/garmin/exportImport'

const MAX_FILES = 40
const MAX_REQUEST_BYTES = 40 * 1024 * 1024

/** Multipart batch of FIT files from the unzipped export; matched to activities by start time. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const length = Number(getRequestHeader(event, 'content-length') ?? 0)
  if (length > MAX_REQUEST_BYTES) throw createError({ statusCode: 413, statusMessage: 'Batch too large.' })
  const parts = (await readMultipartFormData(event)) ?? []
  const files = parts
    .filter((p) => p.filename && p.data.length > 0 && p.data.length <= MAX_FIT_BYTES)
    .slice(0, MAX_FILES)
    .map((p) => ({ name: p.filename!, data: p.data }))
  if (!files.length) throw createError({ statusCode: 400, statusMessage: 'No FIT files in this batch.' })
  const result = await importFitFiles(user.id, files)
  return { ok: true, ...result }
})
