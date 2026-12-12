// @vitest-environment happy-dom

import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TooltipProvider } from '@/components/ui/tooltip'
import { McpMoveNotice } from './McpMoveNotice'
import type { AgentMcpMoveNotice } from './use-agent-mcp-move'

const mocks = vi.hoisted(() => ({ reveal: vi.fn(), write: vi.fn() }))

vi.mock('@/i18n/i18n', () => ({
  getIntlLocale: () => 'en',
  translate: (_key: string, fallback: string, options?: Record<string, string>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (token, name: string) => options?.[name] ?? token)
}))

const CLAUDE = '/private/var/x/home/.claude.json.orca-backup-20261211-090507'
const CODEX = '/private/var/x/home/.codex/config.toml.orca-backup-20261211-090507'

const notice = (patch: Partial<AgentMcpMoveNotice> = {}): AgentMcpMoveNotice => ({
  moved: ['plane', 'docs'],
  backups: [
    { agent: 'claude', path: CLAUDE },
    { agent: 'codex', path: CODEX }
  ],
  refused: [],
  failures: [],
  ...patch
})

const renderNotice = (props: Parameters<typeof McpMoveNotice>[0]) =>
  render(
    <TooltipProvider>
      <McpMoveNotice {...props} />
    </TooltipProvider>
  )

describe('McpMoveNotice', () => {
  beforeEach(() => {
    mocks.reveal.mockReset().mockResolvedValue({ ok: true })
    mocks.write.mockReset().mockResolvedValue(undefined)
    ;(window as unknown as { api: unknown }).api = { shell: { openInFileManager: mocks.reveal } }
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: mocks.write },
      configurable: true
    })
  })
  afterEach(cleanup)

  it('says what moved in one short line, with no path in sight', () => {
    renderNotice({ notice: notice(), isRemote: false })

    expect(
      screen.getByText('Moved plane and docs. A backup of each config was saved next to it.')
    ).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('/private/var')
  })

  it('reveals the one backup in the file manager', async () => {
    renderNotice({
      notice: notice({ moved: ['plane'], backups: [{ agent: 'claude', path: CLAUDE }] }),
      isRemote: false
    })

    await userEvent.click(screen.getByRole('button', { name: 'Show backups' }))
    expect(mocks.reveal).toHaveBeenCalledWith(CLAUDE)
  })

  it('lets the owner pick which of two backups to reveal', async () => {
    renderNotice({ notice: notice(), isRemote: false })

    await userEvent.click(screen.getByRole('button', { name: 'Show backups' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Codex backup' }))
    expect(mocks.reveal).toHaveBeenCalledWith(CODEX)
  })

  it('copies every path over SSH, where there is no file manager to open', async () => {
    renderNotice({ notice: notice(), isRemote: true })

    await userEvent.click(screen.getByRole('button', { name: 'Copy backup paths' }))
    expect(mocks.write).toHaveBeenCalledWith(`${CLAUDE}\n${CODEX}`)
    expect(mocks.reveal).not.toHaveBeenCalled()
    expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument()
  })

  it('shows a refusal and a failure as short lines, and no action when nothing moved', () => {
    renderNotice({
      notice: notice({
        moved: [],
        backups: [],
        refused: [{ name: 'docs', reason: 'it has settings Orca does not keep: cwd' }],
        failures: ['the SSH host is not connected']
      }),
      isRemote: false
    })

    expect(
      screen.getByText('docs was not moved: it has settings Orca does not keep: cwd')
    ).toBeInTheDocument()
    expect(screen.getByText('the SSH host is not connected')).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
