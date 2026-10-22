import { describe, expect, it } from 'vitest'
import { buildFixture } from './fixtures/coachTools'
import { handleMcpMessage, userForToken } from '../../server/services/coachTools/mcp'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any

describe('MCP endpoint', () => {
  const fx = buildFixture()
  const ctx = async () => fx.ctx
  const rpc = (method: string, params?: Record<string, unknown>) =>
    handleMcpMessage({ jsonrpc: '2.0', id: 1, method, params }, ctx) as Promise<Any>

  it('negotiates the protocol version and lists only read tools', async () => {
    const init = await rpc('initialize', { protocolVersion: '2025-03-26' })
    expect(init.result.protocolVersion).toBe('2025-03-26')
    expect((await rpc('initialize', { protocolVersion: '1999-01-01' })).result.protocolVersion).toBe('2025-06-18')
    const list = await rpc('tools/list')
    const names = list.result.tools.map((t: Any) => t.name)
    expect(names).toContain('get_activity_detail')
    expect(names.some((n: string) => n.startsWith('propose_'))).toBe(false)
    expect(list.result.tools[0].inputSchema.type).toBe('object')
  })

  it('calls tools and reports tool errors in-band', async () => {
    const res = await rpc('tools/call', { name: 'get_thresholds', arguments: {} })
    expect(JSON.parse(res.result.content[0].text).bike.ftp).toBe('237 W')
    const blocked = await rpc('tools/call', { name: 'propose_note', arguments: {} })
    expect(blocked.result.isError).toBe(true)
    expect((await rpc('resources/list')).error.code).toBe(-32601)
    expect(await handleMcpMessage({ jsonrpc: '2.0', method: 'notifications/initialized' }, ctx)).toBeNull()
  })

  it('maps bearer tokens to users', () => {
    const cfg = 'a'.repeat(32) + ':user1, ' + 'b'.repeat(32) + ':user2,short:user3'
    expect(userForToken('b'.repeat(32), cfg)).toBe('user2')
    expect(userForToken('short', cfg)).toBeNull()
    expect(userForToken('c'.repeat(32), cfg)).toBeNull()
    expect(userForToken(null, cfg)).toBeNull()
  })
})
