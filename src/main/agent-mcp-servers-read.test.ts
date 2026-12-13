import { describe, expect, it } from 'vitest'
import { readAgentMcpServersFrom } from './agent-mcp-servers-read'

describe('readAgentMcpServersFrom', () => {
  it('merges what each agent lists, and reports an agent it could not read apart from one with none', async () => {
    const read = await readAgentMcpServersFrom([
      {
        agent: 'claude',
        read: async () => JSON.stringify({ mcpServers: { a: { command: 'x' } } })
      },
      {
        agent: 'codex',
        read: async () => {
          throw new Error('EACCES: permission denied')
        }
      }
    ])

    expect(read.servers.map((one) => one.name)).toEqual(['a'])
    expect(read.unreadable).toEqual([{ agent: 'codex', reason: 'EACCES: permission denied' }])
  })

  it('reads an empty config, which a missing file gives, as no servers and nothing unreadable', async () => {
    await expect(
      readAgentMcpServersFrom([
        { agent: 'claude', read: async () => '' },
        { agent: 'codex', read: async () => '' }
      ])
    ).resolves.toEqual({ servers: [], unreadable: [] })
  })
})
