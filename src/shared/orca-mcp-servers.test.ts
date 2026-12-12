import { describe, expect, it } from 'vitest'
import {
  maskOrcaMcpServer,
  maskSecret,
  orcaMcpServersOf,
  resolveOrcaMcpServerInput,
  type OrcaMcpServer
} from './orca-mcp-servers'

const saved: OrcaMcpServer = {
  id: 'a',
  name: 'plane',
  transport: 'stdio',
  command: 'npx',
  args: ['-y', 'plane-mcp'],
  url: '',
  env: { PLANE_API_KEY: 'plane_api_0123456789abcd', SHORT: 'abc' },
  headers: {}
}

describe('Orca MCP servers', () => {
  it('masks every env and header value, keeping only the last four of a long one', () => {
    const masked = maskOrcaMcpServer(saved)
    expect(masked.env).toEqual({ PLANE_API_KEY: '••••••abcd', SHORT: '••••••' })
    expect(JSON.stringify(masked)).not.toContain('plane_api_0123')
    expect(maskSecret('abc')).not.toContain('abc')
  })

  it('keeps a saved secret when an edit sends back its mask, and takes a typed one', () => {
    const edit = { ...maskOrcaMcpServer(saved), env: { PLANE_API_KEY: '••••••abcd', SHORT: 'new' } }
    const resolved = resolveOrcaMcpServerInput(edit, [saved])
    expect(resolved).toMatchObject({
      ok: true,
      id: 'a',
      server: { env: { PLANE_API_KEY: 'plane_api_0123456789abcd', SHORT: 'new' } }
    })
  })

  it('refuses a bad name, a duplicate name, a stdio server with no command and a non-http URL', () => {
    const base = { transport: 'stdio', command: 'x', args: [], url: '', env: {}, headers: {} }
    expect(resolveOrcaMcpServerInput({ ...base, name: 'a b' }, []).ok).toBe(false)
    expect(resolveOrcaMcpServerInput({ ...base, name: 'plane' }, [saved]).ok).toBe(false)
    expect(resolveOrcaMcpServerInput({ ...base, name: 'x', command: ' ' }, []).ok).toBe(false)
    expect(
      resolveOrcaMcpServerInput({ ...base, name: 'x', transport: 'http', url: 'file:///x' }, []).ok
    ).toBe(false)
    expect(resolveOrcaMcpServerInput({ ...base, name: 'x', id: 'gone' }, [saved]).ok).toBe(false)
  })

  it('reads a damaged file as none and drops damaged entries', () => {
    expect(orcaMcpServersOf('{')).toEqual([])
    const file = JSON.stringify({
      servers: [saved, { id: 'b', name: 'bad name' }, { ...saved, id: 'c' }]
    })
    expect(orcaMcpServersOf(file).map((one) => one.id)).toEqual(['a'])
  })
})
