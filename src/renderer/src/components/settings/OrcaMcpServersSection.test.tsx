// @vitest-environment happy-dom

import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { OrcaMcpServer } from '../../../../shared/orca-mcp-servers'

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  save: vi.fn(),
  remove: vi.fn(),
  confirm: vi.fn(),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() })
}))

vi.mock('@/components/confirmation-dialog-context', () => ({
  useConfirmationDialog: () => mocks.confirm
}))
vi.mock('sonner', () => ({ toast: mocks.toast }))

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

const savedAs = (input: Record<string, unknown>): { ok: true; server: OrcaMcpServer } => ({
  ok: true,
  server: { ...SAVED, id: 'new', ...input } as OrcaMcpServer
})

/** The catalog row named `name`: its Add or Manage button lives in it. */
const catalogRow = (name: string): HTMLElement =>
  screen.getByText(name, { selector: '[role="dialog"] *' }).closest('li') as HTMLElement

async function openAdd(): Promise<void> {
  render(<OrcaMcpServersSection />)
  await screen.findByText('plane')
  await userEvent.click(screen.getByRole('button', { name: 'Add a server' }))
  await screen.findByRole('dialog')
}

describe('OrcaMcpServersSection', () => {
  beforeEach(() => {
    mocks.list.mockReset().mockResolvedValue([SAVED])
    mocks.save.mockReset().mockImplementation(async (input) => savedAs(input))
    mocks.remove.mockReset().mockResolvedValue(true)
    mocks.confirm.mockReset().mockResolvedValue(true)
    mocks.toast.success.mockReset()
    mocks.toast.error.mockReset()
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

  it('opens the catalog of servers in categories, searchable, with Custom server', async () => {
    await openAdd()
    const dialog = screen.getByRole('dialog')

    expect(within(dialog).getByText('Add an MCP server')).toBeInTheDocument()
    for (const name of ['GitHub', 'Vercel', 'Sentry', 'Linear', 'Notion', 'Datadog']) {
      expect(within(dialog).getByText(name)).toBeInTheDocument()
    }
    expect(within(dialog).getByRole('radio', { name: 'Coding' })).toBeInTheDocument()

    await userEvent.type(within(dialog).getByLabelText('Search servers'), 'sentr')
    await waitFor(() => expect(within(dialog).queryByText('Vercel')).not.toBeInTheDocument())
    expect(within(dialog).getByText('Sentry')).toBeInTheDocument()
  })

  it('adds a catalog server by its URL in one click and reads the list again', async () => {
    await openAdd()

    await userEvent.click(within(catalogRow('Vercel')).getByRole('button', { name: 'Add' }))

    await waitFor(() =>
      expect(mocks.save).toHaveBeenCalledWith({
        name: 'vercel',
        transport: 'http',
        command: '',
        args: [],
        url: 'https://mcp.vercel.com',
        env: {},
        headers: {}
      })
    )
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(mocks.list).toHaveBeenCalledTimes(2)
    expect(mocks.toast.success).toHaveBeenCalledWith('Vercel added', expect.anything())
  })

  it('opens GitHub as Custom server with its token header, and saves a bare token as Bearer', async () => {
    await openAdd()

    await userEvent.click(within(catalogRow('GitHub')).getByRole('button', { name: 'Add' }))
    expect(await screen.findByText('Custom server')).toBeInTheDocument()
    expect(screen.getByLabelText('Server URL')).toHaveValue('https://api.githubcopilot.com/mcp/')
    expect(screen.getByLabelText('header name 1')).toHaveValue('Authorization')
    const token = screen.getByLabelText('header value 1')
    expect(token).toHaveAttribute('type', 'password')
    await userEvent.click(screen.getByRole('button', { name: 'Show value' }))
    expect(token).toHaveAttribute('type', 'text')

    await userEvent.type(token, 'ghp_secret')
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))

    await waitFor(() =>
      expect(mocks.save).toHaveBeenCalledWith(
        expect.objectContaining({
          name: 'github',
          transport: 'http',
          url: 'https://api.githubcopilot.com/mcp/',
          headers: { Authorization: 'Bearer ghp_secret' }
        })
      )
    )
  })

  it('adds a custom server from one pasted start command, and shows the store’s refusal', async () => {
    mocks.save.mockResolvedValueOnce({ ok: false, error: 'a server with this name already exists' })
    await openAdd()

    await userEvent.click(screen.getAllByRole('button', { name: 'Custom server' })[0])
    fireEvent.change(screen.getByLabelText('Server URL, start command or config'), {
      target: { value: 'npx -y @upstash/context7-mcp' }
    })
    await userEvent.click(screen.getByRole('button', { name: 'Add' }))

    expect(await screen.findByText('a server with this name already exists')).toBeInTheDocument()
    expect(mocks.save.mock.calls[0][0]).toMatchObject({
      transport: 'stdio',
      command: 'npx',
      args: ['-y', '@upstash/context7-mcp']
    })
    expect(mocks.save.mock.calls[0][0]).not.toHaveProperty('id')
  })

  it('lists every server a pasted config names and adds the checked ones', async () => {
    await openAdd()

    await userEvent.click(screen.getAllByRole('button', { name: 'Custom server' })[0])
    fireEvent.change(screen.getByLabelText('Server URL, start command or config'), {
      target: {
        value: JSON.stringify({
          mcpServers: {
            sentry: { url: 'https://mcp.sentry.dev/mcp' },
            files: { command: 'npx', args: ['-y', 'files-mcp'] }
          }
        })
      }
    })
    await userEvent.click(await screen.findByRole('button', { name: 'Add 2 servers' }))

    await waitFor(() => expect(mocks.save).toHaveBeenCalledTimes(2))
    expect(mocks.save.mock.calls.map(([input]) => input.name)).toEqual(['sentry', 'files'])
    expect(mocks.toast.success).toHaveBeenCalledWith('2 servers added', expect.anything())
  })

  it('names one checked server in the singular', async () => {
    await openAdd()

    await userEvent.click(screen.getAllByRole('button', { name: 'Custom server' })[0])
    fireEvent.change(screen.getByLabelText('Server URL, start command or config'), {
      target: {
        value: JSON.stringify({
          mcpServers: {
            plane: { command: 'npx', args: ['-y', 'plane-mcp'] },
            sentry: { url: 'https://mcp.sentry.dev/mcp' }
          }
        })
      }
    })

    expect(await screen.findByRole('button', { name: 'Add 1 server' })).toBeInTheDocument()
  })

  it('reads the list again when a paste stops partway, so the servers it saved show', async () => {
    mocks.save
      .mockImplementationOnce(async (input) => savedAs(input))
      .mockResolvedValueOnce({ ok: false, error: 'the disk is full' })
    await openAdd()

    await userEvent.click(screen.getAllByRole('button', { name: 'Custom server' })[0])
    fireEvent.change(screen.getByLabelText('Server URL, start command or config'), {
      target: {
        value: JSON.stringify({
          mcpServers: {
            sentry: { url: 'https://mcp.sentry.dev/mcp' },
            files: { command: 'npx', args: ['-y', 'files-mcp'] }
          }
        })
      }
    })
    await userEvent.click(await screen.findByRole('button', { name: 'Add 2 servers' }))

    expect(await screen.findByText('the disk is full')).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2))
  })

  it('edits in the same editor, the saved token kept masked and the id kept', async () => {
    render(<OrcaMcpServersSection />)
    await screen.findByText('plane')

    await userEvent.click(screen.getByRole('button', { name: 'Actions for plane' }))
    await userEvent.click(await screen.findByRole('menuitem', { name: 'Edit' }))
    expect(await screen.findByText('Edit plane')).toBeInTheDocument()
    expect(screen.getByLabelText('variable value 1')).toHaveValue('')
    expect(document.body.textContent).not.toContain('abcd')
    fireEvent.change(screen.getByLabelText('Server name'), { target: { value: 'plane2' } })
    await userEvent.click(screen.getByRole('button', { name: 'Save changes' }))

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
