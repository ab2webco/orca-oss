import type { ElectronApplication, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { agentHome, openLeadHome } from './helpers/agent-home'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { OrchestratorGameState } from '../../src/shared/orchestrator-game-state'

// ORCA-1758: the lead Home showed the merge queue, the steward's last move and the active count
// twice with the Display on. Each fact now shows in one place, from one read, Display on or off.

const QUEUE = {
  project: {
    reviews: { provider: 'github', total: 0, url: null, items: [] },
    todo: { provider: 'plane', total: 0, url: null, items: [] },
    queue: {
      provider: 'github',
      entries: [
        {
          id: '#1928',
          title: 'Team thread reads like a group chat',
          url: 'https://github.com/o/r/pull/1928',
          position: 1,
          state: 'checks',
          since: null
        },
        {
          id: '#1929',
          title: 'Working spinner',
          url: 'https://github.com/o/r/pull/1929',
          position: 2,
          state: 'waiting',
          since: null
        }
      ]
    }
  }
}

const opus = (effort: string) => ({ model: 'claude-opus-5-5', effort })

type RuntimeCall = (event: unknown, args: { method: string }) => Promise<{ result?: object }>

// Why an overlay: a queue needs a GitHub remote; the lead and its steward stay the host's own.
async function overlayQueue(electronApp: ElectronApplication): Promise<void> {
  await electronApp.evaluate(({ ipcMain }, overlay) => {
    const { _invokeHandlers: handlers } = ipcMain as unknown as {
      _invokeHandlers: Map<string, RuntimeCall>
    }
    const real = handlers.get('runtime:call')!
    ipcMain.removeHandler('runtime:call')
    ipcMain.handle('runtime:call', async (event, args: { method: string }) => {
      const response = await real(event, args)
      return args.method === 'game.state' && response.result
        ? { ...response, result: { ...response.result, ...overlay } }
        : response
    })
  }, QUEUE)
}

// Why through another tab: the panel re-reads on mount, far sooner than its 20 s poll.
async function rereadPanel(page: Page): Promise<void> {
  await page.evaluate(() => window.__store!.getState().setRightSidebarTab('explorer'))
  await expect(agentHome(page)).toHaveCount(0)
  await openLeadHome(page)
}

const setLook = (page: Page, look: 'display' | 'plain'): Promise<void> =>
  writeSettings(page, { orchestratorGame: { panel: { look } } })

/** How many visible elements of the Home hold `text` as their own words. */
const shownTimes = (page: Page, text: string): Promise<number> =>
  agentHome(page).evaluate(
    (node, wanted) =>
      [...node.querySelectorAll<HTMLElement>('*')].filter(
        (one) =>
          one.checkVisibility() &&
          [...one.childNodes].some(
            (child) => child.nodeType === Node.TEXT_NODE && child.textContent?.includes(wanted)
          )
      ).length,
    text
  )

test('the lead Home shows the queue and the steward once, with the Display on or off', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(240_000)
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
    text: 'node -e "setInterval(() => {}, 1e9)"',
    enter: true
  })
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
  // The steward raised the lead a minute ago, so its move is still recent.
  const at = Date.now() - 60_000
  const steward = {
    version: 1,
    session: 'session-lead',
    ticket: null,
    ...opus('high'),
    phase: 'deciding',
    plan: 'none-yet',
    planSource: null,
    standDown: null,
    pinned: { model: false, effort: false },
    stepsSeen: 2,
    decisions: [
      {
        at,
        moment: 'person',
        phase: 'deciding',
        from: opus('low'),
        to: opus('high'),
        applied: true,
        source: 'default',
        why: 'person'
      }
    ]
  }
  await expect
    .poll(
      async () =>
        (
          await client.call<OrchestratorGameState>('game.state', {
            worktreeId,
            terminalHandle: lead,
            paneKey: pane.paneKey,
            steward
          })
        ).result.agents.find((one) => one.isLeader)?.steward?.phase
    )
    .toBe('deciding')
  await overlayQueue(electronApp)
  await writeSettings(orcaPage, { uiLanguage: 'en' })
  await setLook(orcaPage, 'plain')
  await openLeadHome(orcaPage)
  await rereadPanel(orcaPage)
  const panel = agentHome(orcaPage)
  const carousel = panel.locator('[aria-roledescription="carousel"]')
  const queueLine = panel.locator('[data-agent-home-queue-line]')
  const marks = panel.locator('[data-team-steward-mark]')
  await orcaPage.setViewportSize({ width: 1440, height: 900 })

  // Display off: Home's own line names the queue, and the steward's move shows once, in its fold.
  await expect(queueLine).toHaveText('Queued: 2 · next #1928', { timeout: 30_000 })
  await expect(carousel).toHaveCount(0)
  await expect(marks).toHaveCount(1)
  await expect(panel.locator('[data-agent-home-lead-detail] [data-team-steward-mark]')).toHaveText(
    '↑'
  )
  await expect(panel.locator('[data-agent-home-header] [data-team-steward-mark]')).toHaveCount(0)
  expect(await shownTimes(orcaPage, '#1928')).toBe(1)
  await orcaPage.mouse.move(0, 0)
  await panel.screenshot({ animations: 'disabled', path: testInfo.outputPath('display-off.png') })

  // Display on: it shows the queue, so Home's line goes; the steward still shows once.
  await setLook(orcaPage, 'display')
  await expect(carousel).toBeVisible({ timeout: 10_000 })
  await expect(queueLine).toHaveCount(0)
  await expect(panel.locator('[data-agent-home-needs-you-line]')).toHaveCount(0)
  await carousel.getByRole('button', { name: 'Pause the carousel' }).click()
  await carousel.getByRole('button', { name: 'Summary' }).click()
  const queued = carousel.locator('[data-team-display-kpi]').nth(2)
  await expect(queued.getByRole('img')).toHaveAttribute('aria-label', '2')
  // Active counts the Team now rows: this lead has none.
  await expect(carousel.locator('[data-team-display-kpi]').nth(0).getByRole('img')).toHaveAttribute(
    'aria-label',
    String(await panel.locator('[data-agent-home-member]').count())
  )
  await expect(carousel.locator('[data-team-display-ticker]')).toHaveText('Queue 2, next #1928')
  expect(await shownTimes(orcaPage, '#1928')).toBe(1)
  await expect(marks).toHaveCount(1)
  await orcaPage.mouse.move(0, 0)
  await panel.screenshot({ animations: 'disabled', path: testInfo.outputPath('display-on.png') })

  // The Display's Queued opens the PRs, as Home's line did.
  await queued.click()
  await expect
    .poll(() => orcaPage.evaluate(() => window.__store!.getState().rightSidebarTab))
    .toBe('agent-prs')
})
