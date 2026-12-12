// @vitest-environment happy-dom

import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OrcaMcpServer } from '../../../../shared/orca-mcp-servers'

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  confirm: vi.fn()
}))

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, string>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (token, name: string) => options?.[name] ?? token)
}))
vi.mock('@/components/confirmation-dialog-context', () => ({
  useConfirmationDialog: () => mocks.confirm
}))

import { OrcaMcpServersSection } from './OrcaMcpServersSection'

const SAVED: OrcaMcpServer = {
  id: 'a',
  name: 'plane',
  transport: 'stdio',
  command: 'npx',
  args: ['-y', 'plane-mcp'],
  url: '',
  env: { PLANE_API_KEY: '••••••abcd' },
  headers: {}
}

describe('OrcaMcpServersSection', () => {
  beforeEach(() => {
    mocks.list.mockReset().mockResolvedValue([SAVED])
    mocks.save.mockReset().mockResolvedValue({ ok: true, server: SAVED })
    mocks.remove.mockReset().mockResolvedValue(true)
    mocks.confirm.mockReset().mockResolvedValue(true)
    ;(window as unknown as { api: unknown }).api = {
      orcaMcpServers: { list: mocks.list, save: mocks.save, remove: mocks.remove }
    }
  })
  afterEach(cleanup)

  it('lists the saved servers with their command, never a token', async () => {
    render(<OrcaMcpServersSection />)

    expect(await screen.findByText('plane')).toBeInTheDocument()
    expect(screen.getByText('npx -y plane-mcp')).toBeInTheDocument()
    expect(document.body.textContent).not.toContain('abcd')
  })

  it('adds a server from the dashed row and shows the store’s refusal in the form', async () => {
    mocks.save.mockResolvedValueOnce({ ok: false, error: 'a server with this name already exists' })
    render(<OrcaMcpServersSection />)
    await screen.findByText('plane')

    await userEvent.click(screen.getByRole('button', { name: 'Add a server' }))
    await userEvent.type(screen.getByLabelText('Name'), 'plane')
    await userEvent.type(screen.getByLabelText('Command'), 'npx')
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByText('a server with this name already exists')).toBeInTheDocument()
    expect(mocks.save).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'plane', transport: 'stdio', command: 'npx' })
    )
    expect(mocks.save.mock.calls[0][0]).not.toHaveProperty('id')
  })

  it('edits with the masked value sent back unchanged and the id kept', async () => {
    render(<OrcaMcpServersSection />)
    await screen.findByText('plane')

    await userEvent.click(screen.getByRole('button', { name: 'Actions for plane' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }))
    expect(screen.getByLabelText('Environment (KEY=value, one per line)')).toHaveValue(
      'PLANE_API_KEY=••••••abcd'
    )
    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'plane2' } })
    await userEvent.click(screen.getByRole('button', { name: 'Save' }))

    await waitFor(() => expect(mocks.save).toHaveBeenCalled())
    expect(mocks.save.mock.calls[0][0]).toMatchObject({
      id: 'a',
      name: 'plane2',
      env: { PLANE_API_KEY: '••••••abcd' }
    })
  })

  it('removes a server only after the confirm, and reads the list again', async () => {
    mocks.confirm.mockResolvedValueOnce(false)
    render(<OrcaMcpServersSection />)
    await screen.findByText('plane')

    await userEvent.click(screen.getByRole('button', { name: 'Actions for plane' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }))
    await waitFor(() => expect(mocks.confirm).toHaveBeenCalledTimes(1))
    expect(mocks.remove).not.toHaveBeenCalled()

    await userEvent.click(screen.getByRole('button', { name: 'Actions for plane' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Remove' }))
    await waitFor(() => expect(mocks.remove).toHaveBeenCalledWith('a'))
    expect(mocks.list).toHaveBeenCalledTimes(2)
  })
})
