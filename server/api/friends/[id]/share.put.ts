import { z } from 'zod'
import { eq } from 'drizzle-orm'
import { requireAuth } from '../../../utils/require-auth'
import { parseIdParam } from '../../../utils/plan'
import { useDb, schema } from '../../../db/client'
import { setMyShareLevel } from '../../../services/friends/friendships'
import { shareLevelSchema } from '~~/shared/friends'

const body = z.object({ level: shareLevelSchema })

/** Set what I let this friend see. `[id]` is the friendship id. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const id = parseIdParam(getRouterParam(event, 'id'))
  const parsed = body.safeParse(await readBody(event))
  if (!id || !parsed.success) throw createError({ statusCode: 400, statusMessage: 'Invalid share level' })
  const row = await useDb().query.friendships.findFirst({ where: eq(schema.friendships.id, id) })
  if (!row || (row.userA !== user.id && row.userB !== user.id)) {
    throw createError({ statusCode: 404, statusMessage: 'Friend not found' })
  }
  await setMyShareLevel(user.id, row.userA === user.id ? row.userB : row.userA, parsed.data.level)
  return { ok: true }
})
