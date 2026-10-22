import { getRequestHeaders } from 'h3'
import { useAuth } from '../utils/auth'

/**
 * Attaches the better-auth session to event.context.auth on every request.
 * Reads from cookies; does NOT enforce auth — that's the route's job.
 */
export default defineEventHandler(async (event) => {
  const headers = new Headers()
  for (const [k, v] of Object.entries(getRequestHeaders(event))) {
    if (typeof v === 'string') headers.set(k, v)
  }
  const session = await useAuth().api.getSession({ headers })
  event.context.auth = {
    session: session?.session ?? null,
    user: session?.user ?? null,
  }
})
