import { describe, expect, it, vi } from 'vitest'
import { setupPtyIpcSuite } from './pty-ipc-test-harness'

import { registerPtyHandlers, registerSshPtyProvider, setLocalPtyProvider } from './pty'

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
const LEAF_ID = '11111111-1111-4111-8111-111111111111'
const PANE_KEY = `tab-1:${LEAF_ID}`

function sshProvider(spawn: () => Promise<{ id: string; isReattach?: true }>) {
  return {
    spawn,
    write: vi.fn(),
    resize: vi.fn(),
    shutdown: vi.fn(),
    sendSignal: vi.fn(),
    getCwd: vi.fn(),
    getInitialCwd: vi.fn(),
    clearBuffer: vi.fn(),
    onData: vi.fn(() => () => {}),
    onReplay: vi.fn(() => () => {}),
    onExit: vi.fn(() => () => {}),
    listProcesses: vi.fn(),
    hasChildProcesses: vi.fn(),
    getForegroundProcess: vi.fn(),
    serialize: vi.fn(),
    revive: vi.fn(),
    getDefaultShell: vi.fn(),
    getProfiles: vi.fn(),
    acknowledgeDataEvent: vi.fn()
  }
}

// Why (ORCA-1783): a cold restore reuses the saved PTY id, so the spawn is the only place that knows the pane's shell is new.
describe('pty:spawn reports a fresh pane to the runtime', () => {
  const { handlers, mainWindow } = setupPtyIpcSuite()

  it.each([
    ['a fresh PTY', { id: 'remote-pty' }, [[PANE_KEY]]],
    ['the same PTY reattached', { id: 'remote-pty', isReattach: true as const }, []]
  ])('for %s', async (_name, result, calls) => {
    registerSshPtyProvider('ssh-1', sshProvider(vi.fn(async () => result)) as never)
    const runtime = {
      setPtyController: vi.fn(),
      noteTerminalSpawnCommand: vi.fn(),
      createPreAllocatedTerminalHandle: vi.fn(() => 'term_remote'),
      registerPreAllocatedHandleForPty: vi.fn(),
      notePaneSpawnedFresh: vi.fn()
    }

    registerPtyHandlers(mainWindow as never, runtime as never)
    await handlers.get('pty:spawn')!(null, {
      cols: 80,
      rows: 24,
      connectionId: 'ssh-1',
      tabId: 'tab-1',
      leafId: LEAF_ID,
      env: { ORCA_PANE_KEY: PANE_KEY }
    })

    expect(runtime.notePaneSpawnedFresh.mock.calls).toEqual(calls)
  })

  const FRESH = { id: 'pty-local' }
  const REATTACHED = { id: 'pty-local', isReattach: true as const }
  function localRuntime(result: { id: string; isReattach?: true }) {
    setLocalPtyProvider({
      spawn: vi.fn(async () => result),
      write: vi.fn(),
      resize: vi.fn(),
      kill: vi.fn(),
      shutdown: vi.fn(),
      onData: vi.fn(() => vi.fn()),
      onExit: vi.fn(() => vi.fn()),
      listProcesses: vi.fn(async () => []),
      getForegroundProcess: vi.fn(async () => null)
    } as never)
    const runtime = {
      setPtyController: vi.fn(),
      registerPty: vi.fn(),
      noteTerminalSpawnCommand: vi.fn(),
      onPtySpawned: vi.fn(),
      onPtyExit: vi.fn(),
      onPtyData: vi.fn(),
      createPreAllocatedTerminalHandle: vi.fn(() => 'term_local'),
      registerPreAllocatedHandleForPty: vi.fn(),
      notePaneSpawnedFresh: vi.fn()
    }
    registerPtyHandlers(mainWindow as never, runtime as never)
    return runtime
  }

  it.each([
    ['a fresh local PTY', FRESH, [[PANE_KEY]]],
    ['the same local PTY reattached', REATTACHED, []]
  ])('from the renderer, for %s', async (_name, result, calls) => {
    const runtime = localRuntime(result)
    await handlers.get('pty:spawn')!(null, {
      cols: 80,
      rows: 24,
      tabId: 'tab-1',
      leafId: LEAF_ID,
      worktreeId: 'wt-1',
      env: { ORCA_PANE_KEY: PANE_KEY }
    })
    expect(runtime.notePaneSpawnedFresh.mock.calls).toEqual(calls)
  })

  it.each([
    ['a fresh local PTY', FRESH, [[PANE_KEY]]],
    ['the same local PTY reattached', REATTACHED, []]
  ])('from the runtime controller, for %s', async (_name, result, calls) => {
    const runtime = localRuntime(result)
    const controller = runtime.setPtyController.mock.calls[0]?.[0] as {
      spawn(args: Record<string, unknown>): Promise<{ id: string }>
    }
    await controller.spawn({
      cols: 80,
      rows: 24,
      worktreeId: 'wt-1',
      env: { ORCA_PANE_KEY: PANE_KEY }
    })
    expect(runtime.notePaneSpawnedFresh.mock.calls).toEqual(calls)
  })
})
