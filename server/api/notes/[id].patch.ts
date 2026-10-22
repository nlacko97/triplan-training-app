import { requireAuth } from '../../utils/require-auth'
import { updateNote } from '../../services/notes/service'
import { userToday } from '../../services/technique/load'
import { noteUpdateSchema, type ApiNote } from '~~/shared/schemas/notes'

/** PATCH /api/notes/:id: edit fields, or restore an archived note with `{ status: 'active' }`. */
export default defineEventHandler(async (event): Promise<{ note: ApiNote }> => {
  const user = requireAuth(event)
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id)) throw createError({ statusCode: 400, statusMessage: 'Invalid id' })
  const parsed = noteUpdateSchema.safeParse(await readBody(event))
  if (!parsed.success) {
    throw createError({ statusCode: 400, statusMessage: 'Invalid note', data: parsed.error.flatten() })
  }
  const note = await updateNote(user.id, id, parsed.data, await userToday(user.id))
  if (!note) throw createError({ statusCode: 404, statusMessage: 'Note not found' })
  return { note }
})
