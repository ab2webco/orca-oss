import type { ElectronApplication, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { createStdinLoggingAgent } from './helpers/game-member-stdin-agent'
import { WIDTHS } from './helpers/settings-window'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import { RuntimeClient } from '../../src/cli/runtime-client'
import { advisorMark, openLeadHome } from './helpers/agent-home'

const GB = 1024 ** 3
// Why: one capture per toggle value and width outruns the CI budget; ORCA_CAPTURE_EVIDENCE=1 runs it.
const CAPTURE_EVIDENCE = process.env.ORCA_CAPTURE_EVIDENCE === '1'
const SETTLE_MS = 3_000

/** What the lead's `game.state` gets on top of the real answer: work on every tab and a Jev row. */
const OVERLAY = {
  project: {
    reviews: {
      provider: 'github',
      total: 1,
      url: 'https://github.com/o/r/pulls',
      items: [
        {
          id: '#924',
          title: 'Keep the reflow column',
          url: 'https://github.com/o/r/pull/924',
          status: 'success'
        }
      ]
    },
    todo: { provider: 'plane', total: 0, url: null, items: [] },
    queue: {
      provider: 'github',
      entries: [
        {
          id: '#951',
          title: 'Launch E2E waits',
          url: 'https://github.com/o/r/pull/951',
          position: 1,
          state: 'checks',
          since: null
        }
      ]
    }
  },
  hostCapacity: [
    {
      host: 'local',
      running: 1,
      cap: 4,
      status: 'ok',
      cpuCoreCount: 14,
      totalMemory: 36 * GB,
      availableMemory: 21 * GB,
      loadAverage1m: 3
    },
    {
      host: 'm1',
      running: 0,
      cap: 2,
      status: 'ok',
      cpuCoreCount: 8,
      totalMemory: 16 * GB,
      availableMemory: 9 * GB,
      loadAverage1m: 1
    }
  ]
}
const ADVISOR = {
  model: 'Opus 5.5',
  effort: 'high',
  pinned: { model: false, effort: false },
  line: 'Approved Opus 5.5 for ORCA-1044'
}

type RuntimeCall = (
  event: unknown,
  args: { method: string }
) => Promise<{ result?: { agents?: { isLeader?: boolean }[] } }>

async function overlayGameState(electronApp: ElectronApplication): Promise<void> {
  await electronApp.evaluate(
    ({ ipcMain }, { overlay, advisor }) => {
      const { _invokeHandlers: handlers } = ipcMain as unknown as {
        _invokeHandlers: Map<string, RuntimeCall>
      }
      const real = handlers.get('runtime:call')!
      ipcMain.removeHandler('runtime:call')
      ipcMain.handle('runtime:call', async (event, args: { method: string }) => {
        const response = await real(event, args)
        if (args.method !== 'game.state' || !response.result) {
          return response
        }
        const agents = (response.result.agents ?? []).map((agent) =>
          agent.isLeader ? { ...agent, advisor } : agent
        )
        return { ...response, result: { ...response.result, ...overlay, agents } }
      })
    },
    { overlay: OVERLAY, advisor: ADVISOR }
  )
}

async function setPanel(page: Page, panel: Record<string, unknown>): Promise<void> {
  await writeSettings(page, { orchestratorGame: { panel } })
}

// Why queue-off still draws the queue: V30 has no Queue toggle, so a stored one is ignored (ORCA-1112).
// Why a stored machines-off: the Machines row went with its tab (ORCA-1652); a value saved before
// must not hide the queue or the Advisor row. The PRs row and its tab were removed by decision.
const CASES = [
  { name: 'all-on', panel: {}, queue: true, advisor: true },
  { name: 'queue-off', panel: { tabs: { queue: false } }, queue: true, advisor: true },
  { name: 'machines-off', panel: { tabs: { machines: false } }, queue: true, advisor: true },
  { name: 'advisor-off', panel: { advisor: false }, queue: true, advisor: false }
] as const

// A real lead's game.state drives the panel; only the global Settings layer changes between captures.
test('each panel setting changes the lead Home: the merge queue stays and the Advisor row follows its switch', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(600_000)
  const agent = createStdinLoggingAgent()
  try {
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
    // Why before the lead start: its auto-opened panel stays open, so its first read is overlaid too.
    await overlayGameState(electronApp)
    await client.call('terminal.send', { terminal: lead, text: agent.command, enter: true })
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

    await orcaPage.evaluate(() => {
      const state = window.__store!.getState()
      // Why plugins on: the panel draws no Jev row with the plugin system off.
      state.updateSettings({ uiLanguage: 'en', pluginSystemEnabled: true })
    })
    // The merge queue is one line on the lead's Home, its order the PRs tab's, and the Advisor row
    // sits on that Home since ORCA-1652.
    const panel = await openLeadHome(orcaPage, { timeout: 30_000 })
    const queue = panel.locator('[data-agent-home-queue-line]')

    // Soft, so one run names every setting that changes nothing and still captures each value.
    for (const one of CASES) {
      await setPanel(orcaPage, { look: 'plain', ...one.panel })
      await expect
        .soft(queue, `${one.name}: queue`)
        .toHaveCount(one.queue ? 1 : 0, { timeout: SETTLE_MS })
      await expect
        .soft(advisorMark(orcaPage), `${one.name}: advisor`)
        .toHaveCount(one.advisor ? 1 : 0, { timeout: SETTLE_MS })
      if (!CAPTURE_EVIDENCE) {
        continue
      }
      await orcaPage.mouse.move(0, 0)
      for (const width of WIDTHS) {
        await orcaPage.setViewportSize({ width, height: 900 })
        await panel.screenshot({
          animations: 'disabled',
          path: testInfo.outputPath(`${one.name}-${width}.png`)
        })
      }
      await orcaPage.setViewportSize({ width: 1440, height: 900 })
    }
  } finally {
    agent.dispose()
  }
})
