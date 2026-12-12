import { describe, expect, it } from 'vitest'
import type { OrcaMcpServer } from './orca-mcp-servers'
import {
  claudeOrcaMcpServerDefinitionsOf,
  claudeOrcaMcpServersLaunchOf,
  codexOrcaMcpServersLaunchOf
} from './orca-mcp-servers-launch'

const stdio: OrcaMcpServer = {
  id: 'a',
  name: 'plane',
  transport: 'stdio',
  command: 'npx',
  args: ['-y', 'plane-mcp'],
  url: '',
  env: { PLANE_API_KEY: 'sk-secret-1' },
  headers: {}
}
const http: OrcaMcpServer = {
  id: 'b',
  name: 'docs',
  transport: 'http',
  command: '',
  args: [],
  url: 'https://docs.test/mcp',
  env: {},
  headers: { Authorization: 'Bearer sk-secret-2' }
}

describe('Orca MCP servers launch', () => {
  it('gives Claude one inline config whose secrets are ${…} placeholders filled from the env', () => {
    const launch = claudeOrcaMcpServersLaunchOf([stdio, http])
    expect(launch.args[0]).toBe('--mcp-config')
    expect(launch.args[1]).not.toContain('sk-secret')
    expect(JSON.parse(launch.args[1])).toEqual({
      mcpServers: {
        plane: {
          command: 'npx',
          args: ['-y', 'plane-mcp'],
          env: { PLANE_API_KEY: '${ORCA_MCP_0_E0}' }
        },
        docs: {
          type: 'http',
          url: 'https://docs.test/mcp',
          headers: { Authorization: '${ORCA_MCP_1_H0}' }
        }
      }
    })
    expect(launch.env).toEqual({
      ORCA_MCP_0_E0: 'sk-secret-1',
      ORCA_MCP_1_H0: 'Bearer sk-secret-2'
    })
    expect(claudeOrcaMcpServersLaunchOf([])).toEqual({ args: [], env: {} })
  })

  it('gives Codex -c overrides that name env vars, never the values', () => {
    const launch = codexOrcaMcpServersLaunchOf([stdio, http])
    expect(launch.args).toEqual([
      '-c',
      'mcp_servers.plane.command="npx"',
      '-c',
      'mcp_servers.plane.args=["-y","plane-mcp"]',
      '-c',
      'mcp_servers.plane.env_vars=["PLANE_API_KEY"]',
      '-c',
      'mcp_servers.docs.url="https://docs.test/mcp"',
      '-c',
      'mcp_servers.docs.env_http_headers={"Authorization"="ORCA_MCP_1_H0"}'
    ])
    expect(launch.args.join(' ')).not.toContain('sk-secret')
    expect(launch.env).toEqual({
      PLANE_API_KEY: 'sk-secret-1',
      ORCA_MCP_1_H0: 'Bearer sk-secret-2'
    })
  })

  it('writes real values only into the grant file definitions', () => {
    expect(claudeOrcaMcpServerDefinitionsOf([http])).toEqual({
      docs: {
        type: 'http',
        url: 'https://docs.test/mcp',
        headers: { Authorization: 'Bearer sk-secret-2' }
      }
    })
  })
})
