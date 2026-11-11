import { loadLearnProgress } from '../../services/learn/measure'
import type { ApiLearnProgress } from '../../../shared/learn/schema'

/**
 * The signed-in reader's own Learn progress (articles opened, "Was this
 * useful?" answers). Anonymous readers get an empty answer: their progress
 * stays in their own browser.
 */
export default defineEventHandler(async (event): Promise<ApiLearnProgress> => {
  const user = event.context.auth?.user
  if (!user) return { read: [], useful: {} }
  return loadLearnProgress(user.id)
})
