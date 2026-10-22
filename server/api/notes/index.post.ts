import { requireAuth } from '../../utils/require-auth'
import { createNote } from '../../services/notes/service'
import { userToday } from '../../services/technique/load'
import { noteCreateSchema, type ApiNote } from '~~/shared/schemas/notes'

/** POST /api/notes: add a note typed by the athlete (source 'user'). */
export default defineEventHandler(async (event): Promise<{ note: ApiNote }> => {
  const user = requireAuth(event)
  const parsed = noteCreateSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid note', data: parsed.error.flatten() })
  }
  return { note: await createNote(user.id, parsed.data, 'user', await userToday(user.id)) }
})
