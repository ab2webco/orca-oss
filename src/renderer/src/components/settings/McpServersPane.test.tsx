// @vitest-environment happy-dom

import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentMcpServersRead } from '../../../../shared/agent-mcp-servers'

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  move: vi.fn(),
  confirm: vi.fn(),
  sshConnectionStates: new Map<string, { status: string }>(),
  sshTargetLabels: new Map<string, string>()
}))

vi.mock('@/i18n/i18n', () => ({
  getIntlLocale: () => 'en',
  translate: (_key: string, fallback: string, options?: Record<string, string>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (token, name: string) => options?.[name] ?? token)
}))

vi.mock('@/components/confirmation-dialog-context', () => ({
  useConfirmationDialog: () => mocks.confirm
}))

vi.mock('./OrcaMcpServersSection', () => ({ OrcaMcpServersSection: () => null }))

vi.mock('@/store', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      sshConnectionStates: mocks.sshConnectionStates,
      sshTargetLabels: mocks.sshTargetLabels
    })
}))

import { TooltipProvider } from '@/components/ui/tooltip'
import { McpServersPane } from './McpServersPane'

const renderPane = () =>
  render(
    <TooltipProvider>
      <McpServersPane />
    </TooltipProvider>
  )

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
    mocks.move.mockReset()
    mocks.confirm.mockReset().mockResolvedValue(true)
    ;(window as unknown as { api: unknown }).api = {
      agentMcpServers: { list: mocks.list, move: mocks.move }
    }
  })

  afterEach(cleanup)

  it('lists each server with its agent and the project it is scoped to', async () => {
    mocks.list.mockResolvedValue(READ)

    renderPane()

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

    renderPane()

    expect(
      await screen.findByText(/Codex\s+config could not be read:\s+EACCES/)
    ).toBeInTheDocument()
    expect(screen.getByText('No servers found in your agents.')).toBeInTheDocument()
  })

  it('shows a failed read instead of an empty list', async () => {
    mocks.list.mockRejectedValue(new Error('ipc closed'))

    renderPane()

    expect(await screen.findByText('ipc closed')).toBeInTheDocument()
  })

  it('offers a connected SSH host and reads that host, never a disconnected one', async () => {
    mocks.sshConnectionStates.set('ssh-1', { status: 'connected' })
    mocks.sshConnectionStates.set('ssh-2', { status: 'disconnected' })
    mocks.sshTargetLabels.set('ssh-1', 'build box')
    mocks.sshTargetLabels.set('ssh-2', 'old box')
    mocks.list.mockResolvedValue(READ)

    renderPane()

    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(1))
    expect(screen.getByRole('combobox', { name: 'Host' })).toBeInTheDocument()
    expect(screen.queryByText('old box')).not.toBeInTheDocument()
  })

  it('moves one global server after the confirm, never a project-scoped one, and reads again', async () => {
    mocks.list.mockResolvedValue(READ)
    mocks.move.mockResolvedValue({
      moved: ['tambora'],
      refused: [],
      backup: '/home/u/.claude.json.orca-backup-20261211-090507'
    })
    renderPane()
    await screen.findByText('tambora')

    // Why 2: tambora and docs are global; local-db is scoped to a project.
    const buttons = screen.getAllByRole('button', { name: 'Move to Orca' })
    expect(buttons).toHaveLength(2)
    await userEvent.click(buttons[0])

    await waitFor(() =>
      expect(mocks.move).toHaveBeenCalledWith({ agent: 'claude', names: ['tambora'] })
    )
    expect(mocks.confirm).toHaveBeenCalledTimes(1)
    expect(
      await screen.findByText('Moved tambora. A backup of each config was saved next to it.')
    ).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('/home/u/.claude.json.orca-backup')
    expect(screen.getByRole('button', { name: 'Show backups' })).toBeInTheDocument()
    expect(mocks.list).toHaveBeenCalledTimes(2)
  })

  it('moves every global server per agent with Move all, and nothing when the confirm is declined', async () => {
    mocks.list.mockResolvedValue(READ)
    mocks.move
      .mockResolvedValueOnce({
        moved: ['tambora'],
        refused: [],
        backup: '/c/.claude.json.orca-backup-1'
      })
      .mockResolvedValueOnce({ moved: [], refused: [{ name: 'docs', reason: 'x' }], backup: null })
    mocks.confirm.mockResolvedValueOnce(false)
    renderPane()
    await screen.findByText('tambora')

    await userEvent.click(screen.getByRole('button', { name: 'Move all to Orca' }))
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledTimes(1))
    expect(mocks.move).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'Move all to Orca' }))
    await waitFor(() => expect(mocks.move).toHaveBeenCalledTimes(2))
    expect(mocks.move).toHaveBeenNthCalledWith(1, { agent: 'claude', names: ['tambora'] })
    expect(mocks.move).toHaveBeenNthCalledWith(2, { agent: 'codex', names: ['docs'] })
    expect(await screen.findByText('docs was not moved: x')).toBeInTheDocument()
    // Why names each: "removed from the Claude, Codex config" read as one broken noun.
    expect(mocks.confirm.mock.calls[0][0].description).toContain("Claude's and Codex's config")
  })
})
