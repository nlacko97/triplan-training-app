import { requireAuth } from '../../../utils/require-auth'
import { archiveNote } from '../../../services/notes/service'
import { userToday } from '../../../services/technique/load'
import type { ApiNote } from '~~/shared/schemas/notes'

/** POST /api/notes/:id/archive: hide a note from the coach (kept, restorable). */
export default defineEventHandler(async (event): Promise<{ note: ApiNote }> => {
  const user = requireAuth(event)
  const id = Number(getRouterParam(event, 'id'))
  if (!Number.isInteger(id)) throw createError({ statusCode: 400, statusMessage: 'Invalid id' })
  const note = await archiveNote(user.id, id, await userToday(user.id))
  if (!note) throw createError({ statusCode: 404, statusMessage: 'Note not found' })
  return { note }
})
