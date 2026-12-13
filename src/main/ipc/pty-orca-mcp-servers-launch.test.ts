import { describe, expect, it, vi } from 'vitest'
import type { OrcaMcpServer } from '../../shared/orca-mcp-servers'

vi.mock('../claude/orchestrator-game-launch', async () => {
  const quote = (arg: string): string => `'${arg.replace(/'/g, `'\\''`)}'`
  return {
    withOrchestratorGameArgs: (command: string, launch: { args: string[] }) =>
      command.replace(/^(\S+)/, (exe) => `${exe} ${launch.args.map(quote).join(' ')}`)
  }
})

import {
  isOrcaMcpServersAgentCommand,
  withOrcaMcpServersCommand
} from './pty-orca-mcp-servers-launch'

const servers: OrcaMcpServer[] = [
  {
    id: 'a',
    name: 'plane',
    transport: 'stdio',
    command: 'npx',
    args: [],
    url: '',
    env: { KEY: 'sk-secret' },
    headers: {}
  }
]

describe('withOrcaMcpServersCommand', () => {
  it('puts the servers right after the claude or codex executable, values in env only', () => {
    const claude = withOrcaMcpServersCommand({
      command: 'claude "fix it"',
      servers,
      shell: 'posix'
    })
    expect(claude.command).toMatch(/^claude '--mcp-config' '\{"mcpServers".*\}' "fix it"$/)
    expect(claude.command).not.toContain('sk-secret')
    expect(claude.env).toEqual({ ORCA_MCP_0_E0: 'sk-secret' })
    const codex = withOrcaMcpServersCommand({
      command: '/usr/local/bin/codex --yolo',
      servers,
      shell: 'posix'
    })
    expect(codex.command).toContain("/usr/local/bin/codex '-c' 'mcp_servers.plane.command=\"npx\"'")
    expect(codex.env).toEqual({ KEY: 'sk-secret' })
  })

  it.each([
    ['a granted member', 'claude --mcp-config /f.json --strict-mcp-config'],
    ['a relaunch that has them', `claude --mcp-config '{"x":"\${ORCA_MCP_0_E0}"}'`],
    ['a codex relaunch that has them', 'codex -c \'mcp_servers.plane.command="npx"\''],
    ['a pipeline', 'claude && echo done'],
    ['a wrapper', 'orca claude-teams'],
    ['a plain shell', 'bash']
  ])('leaves %s alone', (_label, command) => {
    expect(withOrcaMcpServersCommand({ command, servers, shell: 'posix' })).toEqual({
      command,
      env: {}
    })
  })

  it('leaves a cmd pane or an unknown shell alone, and every launch when there are no servers', () => {
    expect(withOrcaMcpServersCommand({ command: 'claude', servers, shell: 'cmd' }).command).toBe(
      'claude'
    )
    expect(withOrcaMcpServersCommand({ command: 'claude', servers, shell: null }).command).toBe(
      'claude'
    )
    expect(
      withOrcaMcpServersCommand({ command: 'claude', servers: [], shell: 'posix' }).command
    ).toBe('claude')
  })
})

describe('isOrcaMcpServersAgentCommand', () => {
  it('is true only for a direct claude or codex command', () => {
    expect(isOrcaMcpServersAgentCommand('claude')).toBe(true)
    expect(isOrcaMcpServersAgentCommand('/opt/bin/codex --yolo')).toBe(true)
    expect(isOrcaMcpServersAgentCommand('bash')).toBe(false)
    expect(isOrcaMcpServersAgentCommand(undefined)).toBe(false)
  })
})
