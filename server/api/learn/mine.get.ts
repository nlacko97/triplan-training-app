import { requireAuth } from '../../utils/require-auth'
import { loadLearnMine } from '../../services/learn/yourData'
import type { ApiLearnMine } from '../../../shared/learn/schema'

/** Glossary keys the signed-in athlete has data for (hub: "explains numbers you have"). */
export default defineEventHandler(async (event): Promise<ApiLearnMine> => {
  const user = requireAuth(event)
  return { metrics: await loadLearnMine(user.id) }
})
