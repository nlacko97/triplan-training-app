import { z } from 'zod'
import { requireAuth } from '../../utils/require-auth'
import { isKnownRef, saveFeedback } from '../../services/learn/measure'

const body = z.object({ slug: z.string().regex(/^[a-z0-9-]{1,80}$/), useful: z.boolean().nullable() }).strict()

/** "Was this useful?" for one article (signed-in readers; anonymous answers stay in the browser). */
export default defineEventHandler(async (event) => {
  const user = requireAuth(event)
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Bad request' })
  if (!(await isKnownRef('feedback', parsed.data.slug))) throw createError({ statusCode: 404, statusMessage: 'Article not found' })
  await saveFeedback(user.id, parsed.data.slug, parsed.data.useful)
  setResponseStatus(event, 204)
  return null
})
