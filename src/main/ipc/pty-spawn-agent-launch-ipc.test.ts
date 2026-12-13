import { describe, expect, it, vi } from 'vitest'
import { spawnMock } from './pty-ipc-mock-registry'
import { setupPtyIpcSuite } from './pty-ipc-test-harness'
import { registerPtyHandlers } from './pty'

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

const launch = { agent: 'claude', target: { kind: 'existing', worktree: 'id:wt-1' } }

describe('pty:spawn with an agent launch', () => {
  const { handlers, mainWindow } = setupPtyIpcSuite()

  function register(planAgentPaneLaunch: ReturnType<typeof vi.fn>) {
    const runtime = {
      setPtyController: vi.fn(),
      registerPty: vi.fn(),
      noteTerminalSpawnCommand: vi.fn(),
      onPtySpawned: vi.fn(),
      onPtyExit: vi.fn(),
      onPtyData: vi.fn(),
      planAgentPaneLaunch
    }
    registerPtyHandlers(mainWindow as never, runtime as never)
  }

  it("asks the host to plan the pane's agent before it spawns", async () => {
    const plan = vi.fn(async () => {
      throw new Error('Could not build launch command for claude.')
    })
    register(plan)
    spawnMock.mockClear()

    await expect(
      handlers.get('pty:spawn')!(null, {
        cols: 80,
        rows: 24,
        command: '',
        worktreeId: 'wt-1',
        agentLaunch: { launch }
      })
    ).rejects.toThrow('Could not build launch command for claude.')
    expect(plan).toHaveBeenCalledWith('wt-1', { agent: 'claude' })
    expect(spawnMock).not.toHaveBeenCalled()
  })

  it('refuses a launch for another worktree before planning or spawning', async () => {
    const plan = vi.fn()
    register(plan)
    spawnMock.mockClear()

    await expect(
      handlers.get('pty:spawn')!(null, {
        cols: 80,
        rows: 24,
        command: '',
        worktreeId: 'wt-2',
        agentLaunch: { launch }
      })
    ).rejects.toThrow('agent_launch_request_invalid')
    expect(plan).not.toHaveBeenCalled()
    expect(spawnMock).not.toHaveBeenCalled()
  })
})
