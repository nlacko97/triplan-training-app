import { z } from 'zod'
import { requireAuth } from '../../../utils/require-auth'
import { parseIdParam } from '../../../utils/plan'
import { giveReaction } from '../../../services/friends/reactions'
import { reactionKindSchema } from '~~/shared/friends'

const body = z.object({ kind: reactionKindSchema.default('nod') }).default({ kind: 'nod' })

/** React to a friend's activity, or change your reaction (needs: accepted friend sharing at least `sessions`). */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'workoutId'))
  if (!id) throw createError({ statusCode: 400, statusMessage: 'Invalid id' })
  const b = body.safeParse((await readBody(event).catch(() => undefined)) ?? undefined)
  if (!b.success) throw createError({ statusCode: 400, statusMessage: 'Invalid reaction' })
  await giveReaction(user.id, id, b.data.kind)
  return { ok: true }
})
