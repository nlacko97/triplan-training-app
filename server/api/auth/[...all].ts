import { toWebRequest } from 'h3'
import { useAuth } from '../../utils/auth'

/**
 * Catch-all handler for better-auth.
 * Mounts /api/auth/* — sign-in, sign-up, callback/google, session, etc.
 */
export default defineEventHandler((event) => {
  return useAuth().handler(toWebRequest(event))
})
