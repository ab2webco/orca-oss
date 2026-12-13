import { describe, expect, it } from 'vitest'
import { agentMcpConfigWithout, agentMcpServerDefinitionOf } from './agent-mcp-server-move'

const CLAUDE = JSON.stringify({
  numStartups: 4,
  mcpServers: {
    plane: { command: 'npx', args: ['-y', 'plane-mcp'], env: { PLANE_API_KEY: 'sk-1' } },
    docs: { type: 'http', url: 'https://docs.test/mcp', headers: { Authorization: 'Bearer t' } },
    old: { type: 'sse', url: 'https://old.test/sse' },
    pinned: { command: 'node', cwd: '/srv' }
  },
  projects: { '/work/a': { mcpServers: { local: { command: 'x' } } } }
})

const CODEX = [
  'model = "gpt-5"',
  '',
  '[mcp_servers.docs]',
  'command = "npx"',
  'args = ["-y", \'docs-mcp\']',
  '',
  '[mcp_servers.docs.env]',
  'DOCS_TOKEN = "tok-1"',
  '',
  '[mcp_servers.web]',
  'url = "https://web.test/mcp"',
  'http_headers = { "Authorization" = "Bearer w" }',
  '',
  '[mcp_servers.multi]',
  'command = "x"',
  'args = [',
  '  "a",',
  ']',
  '',
  '[projects."/repo"]',
  'trust_level = "trusted"',
  ''
].join('\n')

describe('agent MCP server move', () => {
  it('reads a Claude user-scope server with its env and headers', () => {
    expect(agentMcpServerDefinitionOf('claude', CLAUDE, 'plane')).toEqual({
      ok: true,
      server: {
        name: 'plane',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', 'plane-mcp'],
        url: '',
        env: { PLANE_API_KEY: 'sk-1' },
        headers: {}
      }
    })
    expect(agentMcpServerDefinitionOf('claude', CLAUDE, 'docs')).toMatchObject({
      ok: true,
      server: {
        transport: 'http',
        url: 'https://docs.test/mcp',
        headers: { Authorization: 'Bearer t' }
      }
    })
  })

  it('refuses what Orca would change or drop, and a project-scoped server', () => {
    expect(agentMcpServerDefinitionOf('claude', CLAUDE, 'old')).toMatchObject({ ok: false })
    expect(agentMcpServerDefinitionOf('claude', CLAUDE, 'pinned')).toEqual({
      ok: false,
      reason: 'it has settings Orca does not keep: cwd'
    })
    expect(agentMcpServerDefinitionOf('claude', CLAUDE, 'local')).toMatchObject({ ok: false })
    expect(agentMcpServerDefinitionOf('codex', CODEX, 'multi')).toEqual({
      ok: false,
      reason: 'Orca cannot read its values exactly'
    })
  })

  it('reads a Codex server with its env table, and http_headers as headers', () => {
    expect(agentMcpServerDefinitionOf('codex', CODEX, 'docs')).toEqual({
      ok: true,
      server: {
        name: 'docs',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', 'docs-mcp'],
        url: '',
        env: { DOCS_TOKEN: 'tok-1' },
        headers: {}
      }
    })
    expect(agentMcpServerDefinitionOf('codex', CODEX, 'web')).toMatchObject({
      ok: true,
      server: {
        transport: 'http',
        url: 'https://web.test/mcp',
        headers: { Authorization: 'Bearer w' }
      }
    })
  })

  it('removes only the moved servers and keeps everything else', () => {
    const claude = JSON.parse(agentMcpConfigWithout('claude', CLAUDE, ['plane', 'docs']))
    expect(Object.keys(claude.mcpServers)).toEqual(['old', 'pinned'])
    expect(claude.numStartups).toBe(4)
    expect(claude.projects['/work/a'].mcpServers.local).toEqual({ command: 'x' })

    const codex = agentMcpConfigWithout('codex', CODEX, ['docs'])
    expect(codex).not.toContain('docs')
    expect(codex).not.toContain('DOCS_TOKEN')
    expect(codex).toContain('model = "gpt-5"\n')
    expect(codex).toContain('[mcp_servers.web]\nurl = "https://web.test/mcp"')
    expect(codex).toContain('[projects."/repo"]\ntrust_level = "trusted"\n')
  })
})
