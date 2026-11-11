import { z } from 'zod'
import { requireAuth } from '../../../../utils/require-auth'
import { dismissPair } from '../../../../services/pairing/partners'

const params = z.object({ id: z.coerce.number().int().positive() })

/** Mark a pair of mine as not together. Idempotent. */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const p = params.safeParse({ id: getRouterParam(event, 'id') })
  if (!p.success) throw createError({ statusCode: 400, statusMessage: 'Invalid id' })
  await dismissPair(user.id, p.data.id)
  return { ok: true }
})
