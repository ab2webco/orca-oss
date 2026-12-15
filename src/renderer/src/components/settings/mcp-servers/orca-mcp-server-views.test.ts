// @vitest-environment happy-dom

import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { OrcaMcpServer } from '../../../../../shared/orca-mcp-servers'
import { BOT_MCP_APPS } from '../../../../../shared/bots/bot-mcp-apps'
import { MCP_SERVER_CATALOG } from '../../../../../shared/mcp-servers/mcp-server-catalog'
import {
  orcaMcpServerDetails,
  orcaMcpServerInputOfTool,
  orcaMcpServerView,
  saveOrcaMcpServer
} from './orca-mcp-server-views'

const HTTP: OrcaMcpServer = {
  id: 'h',
  name: 'github',
  transport: 'http',
  command: '',
  args: [],
  url: 'https://api.githubcopilot.com/mcp/',
  env: {},
  headers: { Authorization: '••••••abcd' }
}
const COMMAND: OrcaMcpServer = {
  id: 'c',
  name: 'plane',
  transport: 'stdio',
  command: 'npx',
  args: ['-y', 'plane-mcp'],
  url: '',
  env: { PLANE_API_KEY: '••••••wxyz' },
  headers: {}
}

describe('orca MCP server views', () => {
  it('shows a saved server to the catalog by its URL or command line', () => {
    expect(orcaMcpServerView(HTTP)).toMatchObject({
      id: 'h',
      name: 'github',
      detail: 'https://api.githubcopilot.com/mcp/',
      transport: 'http',
      remote: false
    })
    expect(orcaMcpServerView({ ...HTTP, headers: {} }).remote).toBe(true)
    expect(orcaMcpServerView(COMMAND)).toMatchObject({
      detail: 'npx -y plane-mcp',
      transport: 'command',
      remote: false
    })
  })

  it('starts the editor with each saved value configured and none of them shown', () => {
    const details = orcaMcpServerDetails(HTTP)
    expect(details.server).toEqual({
      name: 'github',
      url: 'https://api.githubcopilot.com/mcp/',
      transport: 'http',
      headers: [{ key: 'Authorization', configured: true }]
    })
    expect(JSON.stringify(orcaMcpServerDetails(COMMAND))).not.toContain('wxyz')
  })

  it('sends a kept row back as the listed mask and a typed row as typed', () => {
    expect(
      orcaMcpServerInputOfTool(
        {
          name: 'plane',
          command: 'npx',
          args: ['-y', 'plane-mcp'],
          env: [
            { key: 'PLANE_API_KEY', keep: true },
            { key: 'PLANE_URL', value: 'https://plane.example' }
          ]
        },
        COMMAND
      )
    ).toEqual({
      id: 'c',
      name: 'plane',
      transport: 'stdio',
      command: 'npx',
      args: ['-y', 'plane-mcp'],
      url: '',
      env: { PLANE_API_KEY: '••••••wxyz', PLANE_URL: 'https://plane.example' },
      headers: {}
    })
  })

  it('adds a new URL server with no id, its headers only, and drops a kept row it has no value for', () => {
    expect(
      orcaMcpServerInputOfTool({
        name: 'sentry',
        url: 'https://mcp.sentry.dev/mcp',
        transport: 'http',
        headers: [
          { key: 'X-Token', value: 't' },
          { key: 'Ghost', keep: true }
        ]
      })
    ).toEqual({
      name: 'sentry',
      transport: 'http',
      command: '',
      args: [],
      url: 'https://mcp.sentry.dev/mcp',
      env: {},
      headers: { 'X-Token': 't' }
    })
  })

  it('throws the store’s refusal in its own words', async () => {
    const save = vi.fn().mockResolvedValue({ ok: false, error: 'a command is required' })
    ;(window as unknown as { api: unknown }).api = { orcaMcpServers: { save } }
    await expect(saveOrcaMcpServer({ ...COMMAND, command: '' })).rejects.toThrow(
      'a command is required'
    )
  })
})

describe('Add an MCP server catalog', () => {
  const catalog = (file: string): Record<string, unknown> =>
    JSON.parse(readFileSync(join(process.cwd(), file), 'utf8'))
  const valueAt = (entries: Record<string, unknown>, key: string): unknown =>
    key
      .split('.')
      .reduce<unknown>((node, part) => (node as Record<string, unknown>)?.[part], entries)

  it('lists GitHub, Linear and every vendor app once', () => {
    const ids = MCP_SERVER_CATALOG.map((entry) => entry.id)
    expect(new Set(ids).size).toBe(ids.length)
    expect(ids).toEqual(expect.arrayContaining(['github', 'linear', 'vercel', 'notion']))
    expect(ids).toHaveLength(BOT_MCP_APPS.length + 2)
  })

  it('ships each vendor app’s line in English word for word, and in Spanish', () => {
    const en = catalog('src/renderer/src/i18n/locales/en.json')
    const es = catalog('src/renderer/src/i18n/locales/es.json')
    for (const app of BOT_MCP_APPS) {
      expect(valueAt(en, `bots.apps.line.${app.id}`)).toBe(app.line)
      expect(valueAt(es, `bots.apps.line.${app.id}`)).toEqual(expect.any(String))
    }
  })
})
