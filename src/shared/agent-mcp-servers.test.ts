import { describe, expect, it } from 'vitest'
import { claudeMcpServersOf, codexMcpServersOf } from './agent-mcp-servers'

describe('claudeMcpServersOf', () => {
  it('lists user scope first, then each project, with the program or origin and no secrets', () => {
    const servers = claudeMcpServersOf(
      JSON.stringify({
        mcpServers: {
          tambora: { command: 'uvx tambora-mcp', args: ['--token', 'secret'], env: { K: 'v' } },
          plane: { type: 'http', url: 'https://plane.example.com/mcp?key=secret' }
        },
        projects: {
          '/work/helpdesk': { mcpServers: { local: { command: 'node' } } },
          '/work/empty': {}
        }
      })
    )

    expect(servers).toEqual([
      { agent: 'claude', name: 'tambora', transport: 'stdio', detail: 'uvx', project: null },
      {
        agent: 'claude',
        name: 'plane',
        transport: 'http',
        detail: 'https://plane.example.com',
        project: null
      },
      {
        agent: 'claude',
        name: 'local',
        transport: 'stdio',
        detail: 'node',
        project: '/work/helpdesk'
      }
    ])
    expect(JSON.stringify(servers)).not.toContain('secret')
  })

  it('reads a damaged or foreign file as no servers', () => {
    expect(claudeMcpServersOf('{ nope')).toEqual([])
    expect(claudeMcpServersOf('[]')).toEqual([])
    expect(claudeMcpServersOf('{"mcpServers": []}')).toEqual([])
  })
})

describe('codexMcpServersOf', () => {
  it('reads each [mcp_servers.<name>] table, ending at the next table, without its env', () => {
    const servers = codexMcpServersOf(
      [
        'model = "gpt-5"',
        '[mcp_servers.docs]',
        'command = "npx"',
        'args = ["-y", "docs-mcp"]',
        '[mcp_servers.docs.env]',
        'TOKEN = "secret"',
        '[mcp_servers."my server"]',
        "url = 'https://mcp.example.com/sse?k=secret'",
        '[projects."/work"]',
        'command = "not-a-server"'
      ].join('\n')
    )

    expect(servers).toEqual([
      { agent: 'codex', name: 'docs', transport: 'stdio', detail: 'npx', project: null },
      {
        agent: 'codex',
        name: 'my server',
        transport: 'http',
        detail: 'https://mcp.example.com',
        project: null
      }
    ])
  })
})
