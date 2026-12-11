// @vitest-environment happy-dom

import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OrcaMcpServer } from '../../../../shared/orca-mcp-servers'

const mocks = vi.hoisted(() => ({ list: vi.fn() }))

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string) => fallback
}))

import { OrcaMcpServersSection } from './OrcaMcpServersSection'

const server = (name: string, patch: Partial<OrcaMcpServer> = {}): OrcaMcpServer => ({
  id: name,
  name,
  transport: 'stdio',
  command: 'npx',
  args: ['-y', `${name}-mcp`],
  url: '',
  env: { KEY: '••••••abcd' },
  headers: {},
  ...patch
})

describe('OrcaMcpServersSection', () => {
  beforeEach(() => {
    mocks.list.mockReset().mockResolvedValue([server('plane')])
    ;(window as unknown as { api: unknown }).api = { orcaMcpServers: { list: mocks.list } }
  })
  afterEach(cleanup)

  it('lists each saved server with its command or URL, never a token', async () => {
    mocks.list.mockResolvedValue([
      server('plane'),
      server('docs', { transport: 'http', url: 'https://docs.test/mcp', command: '', args: [] })
    ])
    render(<OrcaMcpServersSection />)

    expect(await screen.findByText('plane')).toBeInTheDocument()
    expect(screen.getByText('npx -y plane-mcp')).toBeInTheDocument()
    expect(screen.getByText('https://docs.test/mcp')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('abcd')
  })

  it('reads the store again on Refresh, and shows a failed read', async () => {
    render(<OrcaMcpServersSection />)
    await screen.findByText('plane')

    mocks.list.mockResolvedValueOnce([server('docs')])
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByText('docs')).toBeInTheDocument()
    expect(screen.queryByText('plane')).not.toBeInTheDocument()

    mocks.list.mockRejectedValueOnce(new Error('store unreadable'))
    await userEvent.click(screen.getByRole('button', { name: 'Refresh' }))
    expect(await screen.findByText('store unreadable')).toBeInTheDocument()
  })
})
