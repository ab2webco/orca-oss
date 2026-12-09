/**
 * ORCA-1652: the experimental Team sidebar. A real lead and its owner question drive it; members on
 * other hosts and the merge queue come from providers no E2E host reaches, so they are laid over the
 * real game.state as a launch and GitHub would report them.
 */
import type { ElectronApplication, Page, TestInfo } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { seededReview } from './helpers/game-state-renderer-seed'
import { setTheme, THEMES } from './helpers/settings-window'
import { writeSettings } from './helpers/settings-write'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { RuntimeClient } from '../../src/cli/runtime-client'

// Why these: the left sidebar's own MIN_WIDTH, default and MAX_WIDTH (sidebar/index.tsx, ui.ts).
const PANEL_WIDTHS = [220, 280, 500] as const
// Why gated: every width and theme is evidence for the owner, too slow for each CI run.
const CAPTURE = process.env.ORCA_E2E_CAPTURE === '1'

type Seed = { agents: Record<string, unknown>[]; project: Record<string, unknown> | null }
type RuntimeCall = (event: unknown, args: { method: string }) => Promise<unknown>

/** One wrapper over game.state whose seed each step swaps, instead of stacking wrappers. */
async function installSeed(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    const box = globalThis as unknown as { __teamSidebarSeed?: Seed }
    box.__teamSidebarSeed = { agents: [], project: null }
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, RuntimeCall> })
      ._invokeHandlers
    const real = handlers.get('runtime:call')!
    ipcMain.removeHandler('runtime:call')
    ipcMain.handle('runtime:call', async (event, args: { method: string }) => {
      const response = (await real(event, args)) as {
        result?: { agents?: unknown[]; project?: unknown }
      }
      const seed = box.__teamSidebarSeed
      if (args.method === 'game.state' && response?.result?.agents && seed) {
        response.result.agents = [...response.result.agents, ...seed.agents]
        if (seed.project) {
          response.result.project = seed.project
        }
      }
      return response
    })
  })
}

async function setSeed(app: ElectronApplication, seed: Seed): Promise<void> {
  await app.evaluate(({ BrowserWindow }, next) => {
    ;(globalThis as unknown as { __teamSidebarSeed?: Seed }).__teamSidebarSeed = next
    // Why: the panel re-reads game.state on this event at once, instead of at its next 20 s poll.
    BrowserWindow.getAllWindows().forEach((w) => w.webContents.send('runtime:gameAdvisorChanged'))
  }, seed)
}

const remote = (host: string, stateKnown = true) => ({
  remote: { host, environmentId: `env-${host}`, stateKnown }
})

function member(key: string, displayName: string, extra: Record<string, unknown> = {}) {
  return {
    paneKey: `seed:${key}`,
    displayName,
    agentType: 'claude',
    state: 'working',
    toolName: null,
    isLeader: false,
    isMember: true,
    ...extra
  }
}

const SMALL_TEAM = [
  member('1142', 'Biscuit · ORCA-1142', { review: seededReview(923, 'open', 'success') }),
  member('1141', 'Nibbles · ORCA-1141', { ...remote('imac'), state: 'waiting' }),
  member('1600', 'Pebble · ORCA-1600', { ...remote('m1', false), state: 'done' })
]

const LONG = 'Keep the long-running cross-host reconciliation readable at the narrowest width'
const FULL_TEAM = Array.from({ length: 12 }, (_, index) => {
  const id = 1700 + index
  const host = [{}, remote('imac'), remote('koombea'), remote('m1')][index % 4]!
  return member(`${id}`, index % 3 === 0 ? `ORCA-${id} ${LONG}` : `Member${index} · ORCA-${id}`, {
    ...host,
    ...(index % 2 === 0 ? { review: seededReview(900 + index, 'open', 'pending') } : {})
  })
})

const QUEUE = {
  reviews: null,
  todo: null,
  queue: {
    provider: 'github',
    entries: [
      {
        id: '#951',
        title: 'Launch E2E waits',
        url: 'https://github.com/example/repo/pull/951',
        position: 1,
        state: 'checks',
        since: Date.now()
      },
      {
        id: '#952',
        title: 'Keep the reflow column',
        url: 'https://github.com/example/repo/pull/952',
        position: 2,
        state: 'waiting',
        since: Date.now()
      }
    ]
  }
}

/** The rail and the sidebar panel together, at each panel width and theme. */
async function capturePanel(page: Page, name: string, testInfo: TestInfo): Promise<void> {
  if (!CAPTURE) {
    return
  }
  // Why: a closed menu hands focus back to its trigger, whose tooltip would sit in every frame.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await page.mouse.move(1200, 600)
  for (const width of PANEL_WIDTHS) {
    await page.evaluate((w) => window.__store!.getState().setSidebarWidth(w), width)
    for (const theme of THEMES) {
      await setTheme(page, theme)
      const rail = (await page.locator('[data-team-sidebar-rail]').boundingBox())!
      const panel = (await page.locator('[data-worktree-sidebar-root]').boundingBox())!
      await page.screenshot({
        animations: 'disabled',
        clip: {
          x: rail.x,
          y: panel.y,
          width: panel.x + panel.width - rail.x,
          height: panel.height
        },
        path: testInfo.outputPath(`${name}-${width}-${theme}.png`)
      })
    }
  }
  await page.evaluate(() => window.__store!.getState().setSidebarWidth(280))
}

async function captureWindow(page: Page, name: string, testInfo: TestInfo): Promise<void> {
  if (!CAPTURE) {
    return
  }
  for (const theme of THEMES) {
    await setTheme(page, theme)
    await page.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath(`${name}-${theme}.png`)
    })
  }
}

test('the Team sidebar leads with the team and its right sidebar follows the selection', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(CAPTURE ? 900_000 : 300_000)
  await waitForSessionReady(orcaPage)
  const worktreeId = await waitForActiveWorktree(orcaPage)
  await ensureTerminalVisible(orcaPage)
  await waitForActivePanePtyId(orcaPage)
  const pane = await waitForActivePaneHookDescriptor(orcaPage)
  await installSeed(electronApp)
  await writeSettings(orcaPage, { uiLanguage: 'en', experimentalTeamSidebar: true })
  await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarOpen(false))

  // Off by default: today's sidebar stays; on, the rail and the Team body replace its top.
  const rail = orcaPage.locator('[data-team-sidebar-rail]')
  const body = orcaPage.locator('[data-team-sidebar]')
  await expect(rail).toBeVisible()
  await expect(body).toBeVisible()
  await expect(orcaPage.locator('[data-worktree-sidebar]')).toHaveCount(0)

  // No lead yet: the empty state offers a way to start one, and Projects still lists the repo.
  await expect(body.locator('[data-team-sidebar-notice]')).toContainText('No lead in this project')
  await expect(body.locator('[data-team-sidebar-project]')).toHaveCount(1)
  await capturePanel(orcaPage, 'empty', testInfo)

  const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'))
  const client = new RuntimeClient(userDataDir, 30_000, null, null)
  const lead = (
    await client.call<{ terminal: { handle: string } }>('terminal.resolvePane', {
      paneKey: pane.paneKey
    })
  ).result.terminal.handle
  // Why a foreground process: a lead pane back at its shell is not a live lead.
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
  const endpoint = await readHookEndpoint(electronApp)
  await emitCodexHookStatus(endpoint, {
    paneKey: pane.paneKey,
    worktreeId,
    state: 'working',
    prompt: 'Lead the team'
  })
  await client.call('game.ownerAsk', {
    worktreeId,
    terminalHandle: lead,
    ticket: 'ORCA-1652',
    question: 'Ship the Team sidebar to the lab build?',
    options: ['Yes', 'Not yet']
  })
  await setSeed(electronApp, { agents: SMALL_TEAM, project: QUEUE })
  await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarOpen(false))

  const agents = body.locator('[data-team-sidebar-agent]')
  await expect
    .poll(() => agents.count(), {
      timeout: 120_000,
      message: 'the Team sidebar never drew the team'
    })
    .toBe(4)
  await expect(body.locator('[data-team-sidebar-section="needs-you"]')).toContainText(
    'Ship the Team sidebar to the lab build?'
  )
  // This machine first, then imac, then m1, which reads offline.
  await expect(body.locator('[data-team-sidebar-host]')).toHaveCount(3)
  await expect(body.locator('[data-team-sidebar-host]').nth(2)).toContainText('Offline')
  await expect(body.locator('[data-team-queue]')).toHaveCount(2)
  await capturePanel(orcaPage, 'team', testInfo)

  // A member: the Team panel opens on the right with that member's card expanded.
  await body.locator('[data-team-sidebar-agent="seed:1141"]').click()
  await expect
    .poll(() =>
      orcaPage.evaluate(() => {
        const s = window.__store!.getState()
        return `${s.rightSidebarOpen}:${s.rightSidebarTab}`
      })
    )
    .toBe('true:team')
  await expect(body.locator('[data-team-sidebar-agent="seed:1141"]')).toHaveAttribute(
    'data-current',
    'true'
  )
  await expect(
    orcaPage.locator('[data-team-card="member"] button[aria-expanded="true"]')
  ).toHaveCount(1)
  await captureWindow(orcaPage, 'window-member-selected', testInfo)

  // A project: the right sidebar follows to the Explorer.
  await body.locator('[data-team-sidebar-project]').first().click()
  await expect
    .poll(() => orcaPage.evaluate(() => window.__store!.getState().rightSidebarTab))
    .toBe('explorer')

  // The + menu follows the selection: a project offers a workspace in it, not a ticket.
  await body.locator('[data-team-sidebar-add]').click()
  const menu = orcaPage.getByRole('menu')
  await expect(menu.getByRole('menuitem', { name: 'New workspace' })).toBeVisible()
  await expect(menu.getByRole('menuitem', { name: 'Start from a ticket' })).toHaveCount(0)
  await orcaPage.keyboard.press('Escape')
  await body.locator('[data-team-sidebar-agent]').first().click()
  await body.locator('[data-team-sidebar-add]').click()
  await expect(menu.getByRole('menuitem', { name: 'Start from a ticket' })).toBeVisible()
  await captureWindow(orcaPage, 'window-add-menu-lead', testInfo)
  await orcaPage.keyboard.press('Escape')

  // Twelve members across four hosts, some with long names, stay inside the panel at every width.
  await setSeed(electronApp, { agents: FULL_TEAM, project: QUEUE })
  await expect.poll(() => agents.count(), { timeout: 60_000 }).toBe(13)
  for (const width of PANEL_WIDTHS) {
    await orcaPage.evaluate((w) => window.__store!.getState().setSidebarWidth(w), width)
    const overflow = await body.evaluate((node) => {
      const box = node.getBoundingClientRect()
      return [...node.querySelectorAll('[data-team-sidebar-agent]')].some(
        (row) => row.getBoundingClientRect().right > box.right + 0.5
      )
    })
    expect(overflow, `a member row leaves the panel at ${width}px`).toBe(false)
  }
  await capturePanel(orcaPage, 'team12-long', testInfo)

  // The rail's Workspaces brings back today's list; Team returns to the Team view.
  await rail.locator('[data-team-rail="workspaces"]').click()
  await expect(orcaPage.locator('[data-worktree-sidebar]')).toBeVisible()
  await expect(body).toHaveCount(0)
  await rail.locator('[data-team-rail="team"]').click()
  await expect(body).toBeVisible()
})
