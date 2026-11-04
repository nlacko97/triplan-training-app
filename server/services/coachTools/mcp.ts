import { createHash, timingSafeEqual } from 'node:crypto'
import { inputJsonSchema } from './adapters'
import { runTool, toolsOfKind } from './registry'
import type { ToolContext } from './types'

/**
 * Minimal MCP server (Streamable HTTP, JSON responses, no sessions) exposing
 * the READ and DRAFT coach tools, so an athlete can use their own Claude
 * subscription against their TriPlan data. Draft tools save week drafts and
 * session changes that the athlete accepts in the app. Proposal tools are not
 * exposed: their apply path needs the in-app coach's confirmation UI.
 *
 * Auth v1: personal bearer tokens from `COACH_MCP_TOKENS`
 * ("token:userId,token2:userId2"). OAuth (needed for claude.ai custom
 * connectors) is a follow-up.
 */

export const MCP_PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']

const sha = (s: string) => createHash('sha256').update(s).digest()

/** userId for a bearer token, or null. Constant-time comparison per entry. */
export function userForToken(token: string | null | undefined, config = process.env.COACH_MCP_TOKENS ?? ''): string | null {
  if (!token) return null
  const want = sha(token)
  let found: string | null = null
  for (const entry of config.split(',')) {
    const i = entry.lastIndexOf(':')
    if (i <= 0) continue
    const tok = entry.slice(0, i).trim()
    const userId = entry.slice(i + 1).trim()
    if (tok.length >= 24 && userId && timingSafeEqual(sha(tok), want)) found = userId
  }
  return found
}

type JsonRpcRequest = { jsonrpc: '2.0'; id?: string | number | null; method: string; params?: Record<string, unknown> }
type JsonRpcResponse = { jsonrpc: '2.0'; id: string | number | null; result?: unknown; error?: { code: number; message: string } }

const INSTRUCTIONS =
  "TriPlan coaching data for one triathlete. Start with get_notes (facts the athlete confirmed) and get_activities; " +
  'drill into sessions with get_activity_detail / get_activity_segments (HR and power inside reps or a time/km range) / get_swim_sets. To plan, write structured workouts (never workout text): ' +
  'check_workout validates one; draft_week saves a whole week and draft_session_edit a change to one session, both as drafts ' +
  'the athlete accepts in the app (Plan page) before anything changes. Every other tool is read-only.'

/**
 * Handle one JSON-RPC message. Returns null for notifications (no reply).
 * `ctx` is created lazily so `initialize` / `tools/list` don't hit the DB.
 */
export async function handleMcpMessage(
  msg: JsonRpcRequest,
  ctx: () => Promise<ToolContext>,
): Promise<JsonRpcResponse | null> {
  const id = msg.id ?? null
  const ok = (result: unknown): JsonRpcResponse => ({ jsonrpc: '2.0', id, result })
  const fail = (code: number, message: string): JsonRpcResponse => ({ jsonrpc: '2.0', id, error: { code, message } })
  if (msg.id === undefined) return null
  const tools = toolsOfKind('read', 'draft')

  switch (msg.method) {
    case 'initialize': {
      const asked = String(msg.params?.protocolVersion ?? '')
      return ok({
        protocolVersion: MCP_PROTOCOL_VERSIONS.includes(asked) ? asked : MCP_PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: 'triplan-coach', version: '0.1.0' },
        instructions: INSTRUCTIONS,
      })
    }
    case 'ping':
      return ok({})
    case 'tools/list':
      return ok({
        tools: tools.map((t) => ({
          name: t.name,
          description: t.description,
          inputSchema: inputJsonSchema(t),
          annotations: { readOnlyHint: t.kind === 'read', destructiveHint: false, openWorldHint: false },
        })),
      })
    case 'tools/call': {
      const name = String(msg.params?.name ?? '')
      const res = await runTool(name, msg.params?.arguments ?? {}, await ctx(), tools)
      return ok(
        res.ok
          ? { content: [{ type: 'text', text: JSON.stringify(res.output) }] }
          : { content: [{ type: 'text', text: res.error }], isError: true },
      )
    }
    default:
      return fail(-32601, `Method not found: ${msg.method}`)
  }
}
