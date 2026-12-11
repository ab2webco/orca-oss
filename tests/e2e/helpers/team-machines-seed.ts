import type { ElectronApplication, Locator, Page } from '@stablyai/playwright-test'
import { expect } from './orca-app'
import { emitCodexHookStatus, readHookEndpoint } from './agent-hook-endpoint'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './terminal'
import { RuntimeClient } from '../../../src/cli/runtime-client'
import { openTeamHosts } from './agent-home'

const GB = 1024 ** 3

const reading = (
  cores: number,
  totalGb: number,
  freeGb: number,
  load: number,
  cpu: number,
  diskGb: [number, number]
) => ({
  status: 'ok',
  cpuCoreCount: cores,
  totalMemory: totalGb * GB,
  availableMemory: freeGb * GB,
  loadAverage1m: load,
  cpuUsagePercent: cpu,
  workspaceDiskTotal: diskGb[0] * GB,
  workspaceDiskFree: diskGb[1] * GB
})

const READY = { launch: { kind: 'ready' } }

// Made-up hosts only: no capture may carry a real machine, user or address.
const HOSTS = [
  {
    host: 'local',
    running: 2,
    cap: 4,
    ...reading(12, 32, 18, 3.1, 38, [512, 210]),
    // ORCA-1606: Jev's switches are per host; this one was turned off while studio still routes.
    advisor: { installed: true, router: 'off', hooks: 'none' }
  },
  {
    host: 'studio',
    running: 1,
    cap: 4,
    ...READY,
    ...reading(10, 64, 51, 1.2, 12, [1000, 640]),
    // Its router was turned off too, but the Agent hooks stayed in its accounts' settings.
    advisor: { installed: true, router: 'off', hooks: 'accounts' }
  },
  {
    host: 'buildbox',
    running: 2,
    cap: 3,
    ...READY,
    ...reading(8, 16, 1.2, 9.4, 96, [460, 140]),
    advisor: { installed: false, router: 'active', hooks: 'none' }
  },
  {
    host: 'atelier',
    running: 0,
    cap: 4,
    ...reading(8, 32, 20, 0.4, 7, [500, 320]),
    launch: { kind: 'unregistered', project: 'e2e', reason: 'not on atelier' }
  },
  // An Orca older than ORCA-1252: memory and load, no CPU use or disk, no launch state.
  {
    host: 'veteran',
    running: 0,
    cap: 2,
    status: 'ok',
    cpuCoreCount: 4,
    totalMemory: 8 * GB,
    availableMemory: 5 * GB,
    loadAverage1m: 0.6
  },
  {
    host: 'nas-02',
    running: 0,
    cap: 2,
    status: 'unreachable',
    // ORCA-1148 (P7): when it last answered, as the lead's reader publishes it.
    lastSeenAt: Date.now() - 4 * 60_000,
    launch: { kind: 'unanswered' }
  }
]

type RigGlobal = typeof globalThis & { __machinesBoard?: unknown[] }
type RuntimeCall = (event: unknown, args: { method: string }) => Promise<{ result?: object }>

/** Serves the panel's `game.state` through the real handler with the made-up hosts laid over it. */
export async function seedHosts(electronApp: ElectronApplication): Promise<void> {
  await electronApp.evaluate(({ ipcMain }, hosts) => {
    ;(globalThis as RigGlobal).__machinesBoard = hosts
    const { _invokeHandlers: handlers } = ipcMain as unknown as {
      _invokeHandlers: Map<string, RuntimeCall>
    }
    const real = handlers.get('runtime:call')!
    ipcMain.removeHandler('runtime:call')
    ipcMain.handle('runtime:call', async (event, args: { method: string }) => {
      const response = await real(event, args)
      if (args.method !== 'game.state') {
        return response
      }
      const hostCapacity = (globalThis as RigGlobal).__machinesBoard
      return { ...response, result: { ...response.result, hostCapacity } }
    })
  }, HOSTS)
}

/** A registered lead with the made-up hosts, and the Machines page open, where the board went. */
export async function openHostsBoard(
  electronApp: ElectronApplication,
  orcaPage: Page,
  agentCommand: string
): Promise<Locator> {
  await waitForSessionReady(orcaPage)
  const worktreeId = await waitForActiveWorktree(orcaPage)
  await ensureTerminalVisible(orcaPage)
  await waitForActivePanePtyId(orcaPage)
  const pane = await waitForActivePaneHookDescriptor(orcaPage)
  const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'))
  const client = new RuntimeClient(userDataDir, 30_000, null, null)
  const lead = (
    await client.call<{ terminal: { handle: string } }>('terminal.resolvePane', {
      paneKey: pane.paneKey
    })
  ).result.terminal.handle
  await client.call('terminal.send', {
    terminal: lead,
    text: agentCommand,
    enter: true
  })
  await seedHosts(electronApp)
  await expect
    .poll(async () => {
      const registered = await client.call<{ registered: boolean }>('game.leadRegister', {
        terminalHandle: lead,
        project: 'e2e',
        label: 'Alfred'
      })
      return registered.result.registered
    })
    .toBe(true)
  await emitCodexHookStatus(await readHookEndpoint(electronApp), {
    paneKey: pane.paneKey,
    worktreeId,
    state: 'working',
    prompt: 'Lead the team'
  })
  await expect(orcaPage.getByText('Workspace board moved to the bottom bar').first()).toBeHidden({
    timeout: 15_000
  })
  return openTeamHosts(orcaPage)
}
