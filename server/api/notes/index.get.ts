import { requireAuth } from '../../utils/require-auth'
import { listNotes } from '../../services/notes/service'
import { userToday } from '../../services/technique/load'
import { NOTE_KINDS, type ApiNote, type NoteKind } from '~~/shared/schemas/notes'

/** GET /api/notes?status=active|archived|all&kind=goal,injury: the athlete's notebook. */
export default defineEventHandler(async (event): Promise<{ notes: ApiNote[]; today: string }> => {
  const user = requireAuth(event)
  const q = getQuery(event)
  const status = q.status === 'archived' || q.status === 'all' ? q.status : 'active'
  const kinds = String(q.kind ?? '')
    .split(',')
    .filter((k): k is NoteKind => (NOTE_KINDS as readonly string[]).includes(k))
  const today = await userToday(user.id)
  return { notes: await listNotes(user.id, today, { status, kinds }), today }
})
