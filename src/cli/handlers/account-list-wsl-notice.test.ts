import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ACCOUNT_HANDLERS } from './account'
import type { HandlerContext } from '../dispatch'
import type { RuntimeClient } from '../runtime-client'

const UBUNTU_REPO = { id: 'r1', path: '\\\\wsl.localhost\\Ubuntu\\home\\dev\\app' }
const DEBIAN_REPO = { id: 'r2', path: '//wsl$/Debian/home/dev/api' }
const HOST_REPO = { id: 'r3', path: 'C:\\code\\site' }
const SSH_REPO = { id: 'r4', path: '\\\\wsl.localhost\\Arch\\srv\\x', connectionId: 'ssh-1' }

function snapshotWith(claudeAccounts: Record<string, unknown>[]) {
  return {
    claude: { accounts: claudeAccounts, activeAccountId: null },
    codex: { accounts: [], activeAccountId: null },
    rateLimits: {
      claude: null,
      codex: null,
      inactiveClaudeAccounts: [],
      inactiveCodexAccounts: []
    }
  }
}

describe('`account list` notice for a WSL distro with repos and no Claude account (ORCA-1381)', () => {
  const callMock = vi.fn()
  const client = { call: callMock } as unknown as RuntimeClient
  let logSpy: ReturnType<typeof vi.spyOn>

  function context(json = false): HandlerContext {
    return { client, cwd: process.cwd(), flags: new Map(), json, rawArgs: [] }
  }

  function respondWith(claudeAccounts: Record<string, unknown>[], repos: unknown): void {
    callMock.mockImplementation((method: string) => {
      if (method === 'repo.list') {
        return typeof repos === 'function'
          ? Promise.reject(new Error('unknown method'))
          : Promise.resolve({ id: 't', ok: true, result: { repos }, _meta: { runtimeId: 'r' } })
      }
      if (method === 'accounts.terminalClaudeAccount') {
        return Promise.reject(new Error('no terminal'))
      }
      return Promise.resolve({
        id: 't',
        ok: true,
        result: snapshotWith(claudeAccounts),
        _meta: { runtimeId: 'r' }
      })
    })
  }

  function printed(): string {
    return logSpy.mock.calls.map((call) => String(call[0])).join('\n')
  }

  beforeEach(() => {
    callMock.mockReset()
    logSpy = vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    logSpy.mockRestore()
  })

  it('names each WSL distro whose local repos have no managed Claude account, and how to add one', async () => {
    respondWith(
      [
        { id: 'host', email: 'host@example.com', managedAuthRuntime: 'host' },
        { id: 'deb', email: 'deb@example.com', managedAuthRuntime: 'wsl', wslDistro: 'debian' }
      ],
      [UBUNTU_REPO, DEBIAN_REPO, HOST_REPO, SSH_REPO]
    )

    await ACCOUNT_HANDLERS['account list'](context())

    const output = printed()
    expect(output).toContain(
      'notice: WSL Ubuntu holds local repos but has no managed Claude account. Add one in Settings → Accounts with Account location set to WSL.'
    )
    expect(output).not.toContain('WSL Debian holds')
    expect(output).not.toContain('WSL Arch holds')
  })

  it('also says it when there are no managed accounts at all', async () => {
    respondWith([], [UBUNTU_REPO])

    await ACCOUNT_HANDLERS['account list'](context())

    expect(printed()).toContain('No managed accounts.')
    expect(printed()).toContain('notice: WSL Ubuntu holds local repos')
  })

  it('stays silent when a default-distro WSL account exists, since its distro is unknown here', async () => {
    respondWith(
      [{ id: 'wsl', email: 'wsl@example.com', managedAuthRuntime: 'wsl', wslDistro: null }],
      [UBUNTU_REPO]
    )

    await ACCOUNT_HANDLERS['account list'](context())

    expect(printed()).not.toContain('notice:')
  })

  it('lists the distros in JSON output', async () => {
    respondWith([], [UBUNTU_REPO, DEBIAN_REPO, HOST_REPO])

    await ACCOUNT_HANDLERS['account list'](context(true))

    const report = JSON.parse(printed()) as { result: { wslDistrosWithoutClaudeAccount: string[] } }
    expect(report.result.wslDistrosWithoutClaudeAccount).toEqual(['Ubuntu', 'Debian'])
  })

  it('still lists accounts when the runtime cannot list repos', async () => {
    respondWith([{ id: 'host', email: 'host@example.com' }], () => {})

    await ACCOUNT_HANDLERS['account list'](context())

    expect(printed()).toContain('host@example.com')
    expect(printed()).not.toContain('notice:')
  })
})
