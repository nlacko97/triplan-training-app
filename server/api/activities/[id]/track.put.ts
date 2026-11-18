import { z } from 'zod'
import { requireAuth } from '../../../utils/require-auth'
import { setRunLane } from '../../../services/track/analyse'
import { MAX_LANE } from '~~/shared/track/geometry'
import { trackSessionSummary, type TrackSessionSummary } from '~~/shared/track/fix'

const body = z.object({
  // A lane for this run (remembered as the usual lane), 'watch' to keep the watch distance.
  lane: z.union([z.number().int().min(1).max(MAX_LANE), z.literal('watch')]),
})

/** Pick the lane of a track run, or keep the watch's distance. No GPS fetch: the stored fix covers every lane. */
export default defineEventHandler(async (event): Promise<TrackSessionSummary> => {
  const user = requireAuth(event)
  const id = getRouterParam(event, 'id')
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Missing activity id' })
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Pick a lane from 1 to 8, or the watch distance' })
  const fix = await setRunLane(user.id, id, parsed.data.lane)
  const summary = trackSessionSummary(fix)
  if (!summary) throw createError({ statusCode: 404, statusMessage: 'This run is not a track session' })
  return summary
})
