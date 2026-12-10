/**
 * ORCA-1652: what the owner does in the window, asserted as he sees it. Selecting the lead opens
 * its Home with its question, members and queue; a member opens its own Home; a project opens its
 * files; every rail icon opens its view. Then the window reloads over saved UI state (a right
 * sidebar tab and rail settings already on disk), which is how the dev window broke, and it all
 * runs again.
 */
import type { ElectronApplication, Locator, Page, TestInfo } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { writeSettings } from './helpers/settings-write'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import {
  CAPTURE,
  QUEUE,
  SMALL_TEAM,
  captureRightPanel,
  installTeamSidebarSeed,
  setTeamSidebarSeed
} from './helpers/team-sidebar-seed'
import { RuntimeClient } from '../../src/cli/runtime-client'

const QUESTION = 'Ship the Team sidebar to the lab build?'

function rightSidebar(page: Page): Locator {
  return page.locator('[data-right-sidebar-root]')
}

function rightTab(page: Page, id: string): Locator {
  return rightSidebar(page).locator(`[data-right-sidebar-tab="${id}"]`)
}

async function expectRightTab(page: Page, id: string, label: string): Promise<void> {
  const tab = rightTab(page, id)
  await expect(tab, `the ${label} tab is not the one shown`).toHaveAttribute('aria-current', 'page')
  await expect(tab).toBeVisible()
}

async function startLead(app: ElectronApplication, page: Page): Promise<void> {
  const worktreeId = await waitForActiveWorktree(page)
  await ensureTerminalVisible(page)
  await waitForActivePanePtyId(page)
  const pane = await waitForActivePaneHookDescriptor(page)
  const userDataDir = await app.evaluate(({ app }) => app.getPath('userData'))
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
  await emitCodexHookStatus(await readHookEndpoint(app), {
    paneKey: pane.paneKey,
    worktreeId,
    state: 'working',
    prompt: 'Lead the team'
  })
  await client.call('game.ownerAsk', {
    worktreeId,
    terminalHandle: lead,
    ticket: 'ORCA-1652',
    question: QUESTION,
    options: ['Yes', 'Not yet']
  })
}

/** The page each rail icon opens, by what is on screen once it has opened. */
async function expectRailView(page: Page, id: string): Promise<void> {
  const main = page.locator('main, [role="main"]').first()
  switch (id) {
    case 'workspaces':
      await expect(page.locator('[data-worktree-sidebar]')).toBeVisible()
      return
    case 'search':
      await expect(page.getByRole('dialog').getByRole('combobox')).toBeVisible()
      await page.keyboard.press('Escape')
      return
    case 'tasks':
      await expect(page.locator('[data-task-page]')).toBeVisible()
      return
    case 'automations':
      await expect(page.getByRole('heading', { name: 'Automations', level: 1 })).toBeVisible()
      return
    case 'artifacts':
      await expect(page.getByRole('heading', { name: 'Artifacts', level: 1 })).toBeVisible()
      return
    case 'mobile':
      await expect(page.locator('.mobile-page-root')).toBeVisible()
      return
    case 'dashboard':
      await expect(page.locator('[data-agent-dashboard-sheet]')).toBeVisible()
      return
    default:
      // Why fail: a new rail entry must say here what opening it shows.
      expect(id, `no check for what the ${id} rail entry opens`).toBe('known')
      await expect(main).toBeVisible()
  }
}

async function walk(page: Page, round: string, testInfo: TestInfo): Promise<void> {
  const rail = page.locator('[data-team-sidebar-rail]')
  const body = page.locator('[data-team-sidebar]')
  await rail.locator('[data-team-rail="team"]').click()
  await expect(body).toBeVisible()
  const agents = body.locator('[data-team-sidebar-agent]')
  await expect
    .poll(() => agents.count(), { timeout: 120_000, message: `${round}: the team never drew` })
    .toBe(4)

  // (1) The lead: its Home, with its question, its members by host with PR and CI, the queue.
  await agents.first().click()
  await expectRightTab(page, 'agent', `${round}: lead Home`)
  const home = rightSidebar(page).locator('[data-agent-home]')
  for (const text of [
    QUESTION,
    'Members',
    'Biscuit',
    'Nibbles',
    'Pebble',
    '#923',
    'Launch E2E waits'
  ]) {
    await expect(
      home.getByText(text, { exact: false }).first(),
      `${round}: lead Home lacks ${text}`
    ).toBeVisible()
  }
  // The question still holds after the UI save that a selection triggers echoes back.
  await page.waitForTimeout(1_500)
  await expectRightTab(page, 'agent', `${round}: lead Home after the UI save`)
  await captureRightPanel(page, `${round}-lead-home`, testInfo)

  // (2) A member: its own Home, with its work, its PR and CI, and its actions.
  await body.locator('[data-team-sidebar-agent="seed:1142"]').click()
  await expectRightTab(page, 'agent', `${round}: member Home`)
  await expect(home.locator('[data-agent-home-header]')).toContainText('Biscuit')
  await expect(home.getByText('#923').first()).toBeVisible()
  await expect(home.locator('[data-agent-home-section="work"]')).toBeVisible()
  await page.waitForTimeout(1_500)
  await expectRightTab(page, 'agent', `${round}: member Home after the UI save`)
  await captureRightPanel(page, `${round}-member-home`, testInfo)

  // (3) A project: its files.
  await body.locator('[data-team-sidebar-project]').first().click()
  await expectRightTab(page, 'explorer', `${round}: project Files`)
  await expect(rightSidebar(page).getByText('package.json').first()).toBeVisible()

  // (4) Every icon on the rail opens its view.
  const ids = await rail
    .locator('[data-team-rail]')
    .evaluateAll((buttons) => buttons.map((b) => (b as HTMLElement).dataset.teamRail ?? ''))
  for (const id of ids.filter((one) => !['team', 'more', 'help', 'settings'].includes(one))) {
    await rail.locator(`[data-team-rail="${id}"]`).click()
    await expectRailView(page, id)
  }
  await rail.locator('[data-team-rail="team"]').click()
  await expect(body).toBeVisible()
}

test('the right sidebar and rail open what the owner selects, also after a reload over saved UI', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(CAPTURE ? 900_000 : 480_000)
  await waitForSessionReady(orcaPage)
  await installTeamSidebarSeed(electronApp)
  await writeSettings(orcaPage, { uiLanguage: 'en' })
  await startLead(electronApp, orcaPage)
  await setTeamSidebarSeed(electronApp, { agents: SMALL_TEAM, project: QUEUE })

  await walk(orcaPage, 'fresh', testInfo)

  // (5) Saved UI state on disk, as a profile that has run before: Files open, Search and Mobile
  // off the rail.
  await orcaPage.evaluate(async () => {
    await window.api.ui.set({ rightSidebarOpen: true, rightSidebarTab: 'explorer' })
  })
  await writeSettings(orcaPage, { railEntries: { hidden: ['search'] }, showMobileButton: false })
  await orcaPage.reload({ waitUntil: 'domcontentloaded' })
  await waitForSessionReady(orcaPage)
  for (const id of ['search', 'mobile']) {
    await expect(orcaPage.locator(`[data-team-sidebar-rail] [data-team-rail="${id}"]`)).toHaveCount(
      0
    )
  }
  await walk(orcaPage, 'reloaded', testInfo)
})
