import { describe, expect, it, vi } from 'vitest'
import { makeDeferred } from './pty-ipc-test-constants'
import { setupPtyIpcSuite } from './pty-ipc-test-harness'
import { registerPtyHandlers, registerSshPtyProvider, getLocalPtyProvider } from './pty'
import { parsePtySessionListScope } from './pty-session-list-scope'

vi.mock('electron', () => import('./pty-ipc-mock-registry').then((m) => m.electronModuleMock()))
vi.mock('fs', () => import('./pty-ipc-mock-registry').then((m) => m.fsModuleMock()))
vi.mock('node-pty', () => import('./pty-ipc-mock-registry').then((m) => m.nodePtyModuleMock()))
vi.mock('node:child_process', async (importOriginal) =>
  (await import('./pty-ipc-mock-registry')).childProcessModuleMock(await importOriginal())
)
vi.mock('../opencode/hook-service', () =>
  import('./pty-ipc-mock-registry').then((m) => m.openCodeHookServiceModuleMock())
)
vi.mock('../mimo/hook-service', () =>
  import('./pty-ipc-mock-registry').then((m) => m.mimoHookServiceModuleMock())
)
vi.mock('../agent-hooks/server', () =>
  import('./pty-ipc-mock-registry').then((m) => m.agentHookServerModuleMock())
)
vi.mock('../pi/titlebar-extension-service', () =>
  import('./pty-ipc-mock-registry').then((m) => m.piTitlebarExtensionModuleMock())
)
vi.mock('../pwsh', () => import('./pty-ipc-mock-registry').then((m) => m.pwshModuleMock()))
vi.mock('../wsl', async (importOriginal) =>
  (await import('./pty-ipc-mock-registry')).wslModuleMock(await importOriginal())
)
vi.mock('../telemetry/client', () =>
  import('./pty-ipc-mock-registry').then((m) => m.telemetryClientModuleMock())
)
vi.mock('../telemetry/classify-error', () =>
  import('./pty-ipc-mock-registry').then((m) => m.classifyErrorModuleMock())
)
vi.mock('../cli/linux-terminal-orca-cli-shim', () =>
  import('./pty-ipc-mock-registry').then((m) => m.linuxCliShimModuleMock())
)
vi.mock('../memory/pty-registry', () =>
  import('./pty-ipc-mock-registry').then((m) => m.ptyRegistryModuleMock())
)
vi.mock('../agent-hooks/migration-unsupported-pty-state', () =>
  import('./pty-ipc-mock-registry').then((m) => m.migrationUnsupportedPtyModuleMock())
)
vi.mock('../codex/codex-pane-account-registry', () =>
  import('./pty-ipc-mock-registry').then((m) => m.codexPaneAccountRegistryModuleMock())
)
vi.mock('../codex/codex-state-db-backfill-recovery', () =>
  import('./pty-ipc-mock-registry').then((m) => m.codexBackfillRecoveryModuleMock())
)

type Listed = { id: string }[]

function sshProvider(listProcesses: () => Promise<{ id: string; cwd: string; title: string }[]>) {
  return {
    spawn: vi.fn(),
    write: vi.fn(),
    resize: vi.fn(),
    shutdown: vi.fn(),
    sendSignal: vi.fn(),
    getCwd: vi.fn(),
    getInitialCwd: vi.fn(),
    clearBuffer: vi.fn(),
    onData: vi.fn(() => () => {}),
    onExit: vi.fn(() => () => {}),
    listProcesses,
    hasChildProcesses: vi.fn(),
    getForegroundProcess: vi.fn(),
    serialize: vi.fn(),
    revive: vi.fn(),
    getDefaultShell: vi.fn(),
    getProfiles: vi.fn()
  } as never
}

describe('parsePtySessionListScope', () => {
  it('takes no scope, this machine, or one named connection', () => {
    expect(parsePtySessionListScope(undefined)).toBeUndefined()
    expect(parsePtySessionListScope({ connectionId: null })).toEqual({ connectionId: null })
    expect(parsePtySessionListScope({ connectionId: 'ssh-1', includeUnrouted: false })).toEqual({
      connectionId: 'ssh-1'
    })
  })

  it('refuses a malformed scope and the unrouted diagnostic this build lacks', () => {
    for (const scope of [
      null,
      'ssh-1',
      {},
      { connectionId: '  ' },
      { connectionId: 7 },
      { connectionId: null, includeUnrouted: true },
      { connectionId: null, includeUnrouted: 'yes' }
    ]) {
      expect(() => parsePtySessionListScope(scope)).toThrow('invalid_pty_session_list_scope')
    }
  })
})

describe('pty:listSessions with a scope', () => {
  const { handlers, mainWindow } = setupPtyIpcSuite()

  it('lists only the named SSH host, and its failure reaches the caller', async () => {
    registerPtyHandlers(mainWindow as never)
    const localList = vi.spyOn(getLocalPtyProvider(), 'listProcesses')
    const sshList = vi.fn(async () => [{ id: 'remote-pty', cwd: '/r', title: 'sh' }])
    registerSshPtyProvider('ssh-1', sshProvider(sshList))
    const list = handlers.get('pty:listSessions')!

    const listed = (await list(null, { connectionId: 'ssh-1' })) as Listed
    expect(listed.map((session) => session.id)).toEqual(['remote-pty'])
    expect(localList).not.toHaveBeenCalled()

    sshList.mockRejectedValueOnce(new Error('ssh down'))
    await expect(list(null, { connectionId: 'ssh-1' })).rejects.toThrow('ssh down')
    // Unscoped, the same failure still reads as an empty host.
    sshList.mockRejectedValueOnce(new Error('ssh down'))
    await expect(list(null, undefined)).resolves.toBeDefined()
  })

  it('refuses a malformed scope, and a connection with no PTY host rather than answering empty', async () => {
    registerPtyHandlers(mainWindow as never)
    await expect(
      handlers.get('pty:listSessions')!(null, { connectionId: 'ssh-gone' })
    ).rejects.toThrow('No PTY provider for connection "ssh-gone"')
    await expect(
      handlers.get('pty:listSessions')!(null, { connectionId: null, includeUnrouted: true })
    ).rejects.toThrow('invalid_pty_session_list_scope')
  })

  it('lists this machine only after its PTY provider has started', async () => {
    const startup = makeDeferred()
    registerPtyHandlers(
      mainWindow as never,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      { awaitLocalPtyProviderStartup: () => startup.promise }
    )
    const localList = vi.spyOn(getLocalPtyProvider(), 'listProcesses').mockResolvedValue([])
    const sshList = vi.fn(async () => [])
    registerSshPtyProvider('ssh-1', sshProvider(sshList))

    const pending = handlers.get('pty:listSessions')!(null, { connectionId: null })
    await Promise.resolve()
    expect(localList).not.toHaveBeenCalled()
    startup.resolve()
    await pending
    expect(localList).toHaveBeenCalledTimes(1)
    expect(sshList).not.toHaveBeenCalled()
  })
})
