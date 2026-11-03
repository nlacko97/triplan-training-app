import { createCoachData } from '../services/coachTools/data'
import { handleMcpMessage, userForToken } from '../services/coachTools/mcp'
import { createDraftWriter } from '../services/plan/weekDraft'
import type { ToolContext } from '../services/coachTools/types'

/**
 * POST /api/mcp: MCP endpoint over the read + draft coach tools
 * (services/coachTools/mcp.ts). Auth: `Authorization: Bearer <token>` matched
 * against COACH_MCP_TOKENS; the token decides whose data the tools read.
 *
 *   claude mcp add --transport http triplan http://localhost:3000/api/mcp \
 *     --header "Authorization: Bearer <token>"
 */
export default defineEventHandler(async (event) => {
  const auth = getHeader(event, 'authorization') ?? ''
  const userId = userForToken(auth.startsWith('Bearer ') ? auth.slice(7).trim() : null)
  if (!userId) {
    setResponseHeader(event, 'WWW-Authenticate', 'Bearer')
    throw createError({ statusCode: 401, statusMessage: 'Unauthorized' })
  }
  const body = await readBody(event)
  if (!body || typeof body !== 'object' || Array.isArray(body) || typeof body.method !== 'string') {
    setResponseStatus(event, 400)
    return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request (batches are not supported)' } }
  }
  let ctx: ToolContext | null = null
  const reply = await handleMcpMessage(body, async () => (ctx ??= { data: await createCoachData(userId), drafts: createDraftWriter(userId) }))
  if (!reply) {
    setResponseStatus(event, 202)
    return null
  }
  return reply
})
