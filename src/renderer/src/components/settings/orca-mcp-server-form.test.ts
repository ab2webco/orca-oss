import { describe, expect, it } from 'vitest'
import { orcaMcpServerDraftOf, orcaMcpServerInputOf } from './orca-mcp-server-form'

describe('Orca MCP server form', () => {
  it('turns the lines into args, env and headers, splitting at the first separator only', () => {
    const input = orcaMcpServerInputOf({
      name: 'plane',
      transport: 'stdio',
      command: 'npx',
      args: '-y\n plane-mcp \n\n--flag=a b',
      url: '',
      env: 'KEY=a=b\nbad line\n=x',
      headers: 'Authorization: Bearer x:y'
    })
    expect(input.args).toEqual(['-y', 'plane-mcp', '--flag=a b'])
    expect(input.env).toEqual({ KEY: 'a=b' })
    expect(input.headers).toEqual({ Authorization: 'Bearer x:y' })
    expect('id' in input).toBe(false)
  })

  it('round-trips a saved server, so an untouched edit sends back what it was shown', () => {
    const server = {
      id: 'a',
      name: 'docs',
      transport: 'http' as const,
      command: '',
      args: [],
      url: 'https://x.test/mcp',
      env: {},
      headers: { Authorization: '••••••abcd' }
    }
    expect(orcaMcpServerInputOf(orcaMcpServerDraftOf(server))).toEqual(server)
  })
})
