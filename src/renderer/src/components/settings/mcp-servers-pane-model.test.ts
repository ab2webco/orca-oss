import { describe, expect, it } from 'vitest'
import type { AgentMcpServer } from '../../../../shared/agent-mcp-servers'
import { agentMcpServerCountsOf, agentMcpServerRowsOf } from './mcp-servers-pane-model'

const server = (over: Partial<AgentMcpServer>): AgentMcpServer => ({
  agent: 'claude',
  name: 'plane',
  transport: 'stdio',
  detail: 'uvx',
  project: null,
  ...over
})

describe('agentMcpServerRowsOf', () => {
  it('names the project a server is scoped to by its last folder, on both path styles', () => {
    const rows = agentMcpServerRowsOf([
      server({ name: 'a' }),
      server({ name: 'b', project: '/Users/me/work/helpdesk_netsat/' }),
      server({ agent: 'codex', name: 'c', project: 'C:\\work\\site' })
    ])

    expect(rows.map((row) => [row.name, row.agentLabel, row.projectName])).toEqual([
      ['a', 'Claude', null],
      ['b', 'Claude', 'helpdesk_netsat'],
      ['c', 'Codex', 'site']
    ])
  })

  it('keeps a server both agents list, and one a project repeats, as separate rows', () => {
    const rows = agentMcpServerRowsOf([
      server({}),
      server({ agent: 'codex' }),
      server({ project: '/p' })
    ])
    expect(new Set(rows.map((row) => row.key)).size).toBe(3)
  })
})

describe('agentMcpServerCountsOf', () => {
  it('counts per agent that lists any, and says nothing for none', () => {
    expect(
      agentMcpServerCountsOf([server({}), server({ name: 'b' }), server({ agent: 'codex' })])
    ).toBe('Claude: 2, Codex: 1')
    expect(agentMcpServerCountsOf([])).toBe('')
  })
})
