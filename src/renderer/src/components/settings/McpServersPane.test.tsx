// @vitest-environment happy-dom

import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentMcpServersRead } from '../../../../shared/agent-mcp-servers'

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  sshConnectionStates: new Map<string, { status: string }>(),
  sshTargetLabels: new Map<string, string>()
}))

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, string>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (token, name: string) => options?.[name] ?? token)
}))

vi.mock('./OrcaMcpServersSection', () => ({ OrcaMcpServersSection: () => null }))

vi.mock('@/store', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      sshConnectionStates: mocks.sshConnectionStates,
      sshTargetLabels: mocks.sshTargetLabels
    })
}))

import { McpServersPane } from './McpServersPane'

const READ: AgentMcpServersRead = {
  servers: [
    { agent: 'claude', name: 'tambora', transport: 'stdio', detail: 'uvx', project: null },
    {
      agent: 'claude',
      name: 'local-db',
      transport: 'stdio',
      detail: 'node',
      project: '/work/helpdesk_netsat'
    },
    { agent: 'codex', name: 'docs', transport: 'stdio', detail: 'npx', project: null }
  ],
  unreadable: []
}

describe('McpServersPane', () => {
  beforeEach(() => {
    mocks.list.mockReset()
    mocks.sshConnectionStates.clear()
    mocks.sshTargetLabels.clear()
    ;(window as unknown as { api: unknown }).api = { agentMcpServers: { list: mocks.list } }
  })

  afterEach(cleanup)

  it('lists each server with its agent and the project it is scoped to', async () => {
    mocks.list.mockResolvedValue(READ)

    render(<McpServersPane />)

    expect(await screen.findByText('Servers found in Claude: 2, Codex: 1')).toBeInTheDocument()
    expect(screen.getByText('tambora')).toBeInTheDocument()
    expect(screen.getByText('Claude · Only in helpdesk_netsat')).toBeInTheDocument()
    expect(screen.getByText('Codex')).toBeInTheDocument()
    expect(mocks.list).toHaveBeenCalledWith(undefined)
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument()
  })

  it('says an agent config it could not read apart from having no servers', async () => {
    mocks.list.mockResolvedValue({
      servers: [],
      unreadable: [{ agent: 'codex', reason: 'EACCES: permission denied' }]
    })

    render(<McpServersPane />)

    expect(
      await screen.findByText(/Codex\s+config could not be read:\s+EACCES/)
    ).toBeInTheDocument()
    expect(screen.getByText('No servers found in your agents.')).toBeInTheDocument()
  })

  it('shows a failed read instead of an empty list', async () => {
    mocks.list.mockRejectedValue(new Error('ipc closed'))

    render(<McpServersPane />)

    expect(await screen.findByText('ipc closed')).toBeInTheDocument()
  })

  it('offers a connected SSH host and reads that host, never a disconnected one', async () => {
    mocks.sshConnectionStates.set('ssh-1', { status: 'connected' })
    mocks.sshConnectionStates.set('ssh-2', { status: 'disconnected' })
    mocks.sshTargetLabels.set('ssh-1', 'build box')
    mocks.sshTargetLabels.set('ssh-2', 'old box')
    mocks.list.mockResolvedValue(READ)

    render(<McpServersPane />)

    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('combobox', { name: 'Host' })).toBeInTheDocument()
    expect(screen.queryByText('old box')).not.toBeInTheDocument()
  })
})
