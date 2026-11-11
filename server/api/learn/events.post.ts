import { z } from 'zod'
import { isKnownRef, recordEvent } from '../../services/learn/measure'
import { LEARN_EVENT_KINDS } from '../../../shared/learn/schema'

const body = z.object({ kind: z.enum(LEARN_EVENT_KINDS), ref: z.string().regex(/^[a-z0-9-]{1,80}$/) }).strict()

/**
 * Counts an explainer open or an article read. Anonymous readers get a 204 and
 * nothing is stored, so public pages can call it without checking for a session.
 */
export default defineEventHandler(async (event) => {
  setResponseStatus(event, 204)
  const user = event.context.auth?.user
  if (!user) return null
  const parsed = body.safeParse(await readBody(event))
  if (!parsed.success) throw createError({ statusCode: 400, statusMessage: 'Bad request' })
  if (!(await isKnownRef(parsed.data.kind, parsed.data.ref))) throw createError({ statusCode: 404, statusMessage: 'Unknown ref' })
  await recordEvent(user.id, parsed.data.kind, parsed.data.ref)
  return null
})
