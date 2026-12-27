/**
 * ORCA-1652: what the owner does in the window, asserted as he sees it. Selecting the lead opens
 * its Home with its question, members and queue; a member opens its own Home; the lead's project
 * opens its team and a project with no lead its files (ORCA-1757); every rail icon opens its view. Then the window reloads over saved UI state (a right
 * sidebar tab and rail settings already on disk), which is how the dev window broke, and it all
 * runs again.
 */
import type { Locator, Page, TestInfo } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { writeSettings } from './helpers/settings-write'
import { waitForSessionReady } from './helpers/store'
import { startLead } from './helpers/team-sidebar-lead'
import {
  addProjectWithoutLead,
  clickTeamSidebarProject
} from './helpers/team-sidebar-project-without-lead'
import {
  CAPTURE,
  QUEUE,
  SMALL_TEAM,
  captureRightPanel,
  installTeamSidebarSeed,
  setTeamSidebarSeed
} from './helpers/team-sidebar-seed'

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
    case 'machines':
      await expect(page.locator('[data-team-machines-page]')).toBeVisible()
      await expect(page.locator('[data-team-machine="local"]')).toBeVisible()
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

/** lead and plain are repo ids; leadName is the lead's project as its team row names it. */
type Projects = { lead: string; leadName: string; plain: string }

async function walk(
  page: Page,
  round: string,
  projects: Projects,
  testInfo: TestInfo
): Promise<void> {
  const rail = page.locator('[data-team-sidebar-rail]')
  const body = page.locator('[data-team-sidebar]')
  await rail.locator('[data-team-rail="team"]').click()
  await expect(body).toBeVisible()
  const agents = body.locator('[data-team-sidebar-agent]')
  // The lead's row, by its project's name: the open team's, or its row under Leads once another opens.
  const leadRowCss = `[data-team-sidebar-team=${JSON.stringify(projects.leadName)}] :is([data-sidebar-team-row="lead"], [data-team-sidebar-lead])`
  const leadRow = body.locator(leadRowCss)
  await expect
    .poll(() => agents.count(), { timeout: 120_000, message: `${round}: the team never drew` })
    .toBe(4)

  // (1) The lead: its Home, with a line for what waits, Team now with PR and CI, a queue line.
  await agents.first().click()
  await expectRightTab(page, 'agent', `${round}: lead Home`)
  const home = rightSidebar(page).locator('[data-agent-home]')
  await expect(
    home.locator('[data-agent-home-needs-you-line]'),
    `${round}: lead Home lacks the line to Bandeja`
  ).toBeVisible()
  await expect(
    home.locator('[data-agent-home-queue-line]'),
    `${round}: lead Home lacks the queue line`
  ).toBeVisible()
  for (const text of ['Team now', 'Biscuit', 'Nibbles', 'Pebble', '#923']) {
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

  // (3) The open project shows once, as the header and its team, never again in Projects
  // (ORCA-1783); a project with no lead opens its files, and the lead's project, now a row in
  // Leads, opens its team.
  await expect(body.locator(`[data-team-sidebar-project="${projects.lead}"]`)).toHaveCount(0)
  await leadRow.click()
  await expectRightTab(page, 'agent', `${round}: lead's project`)
  await expect(home).toHaveAttribute('data-agent-home-role', 'lead')
  await clickTeamSidebarProject(body, projects.plain)
  await expectRightTab(page, 'explorer', `${round}: project Files`)
  await expect(rightSidebar(page).getByText('package.json').first()).toBeVisible()
  // Why back to the lead's project: the rail views below read the selected project's team.
  // Why one CSS chain: chaining the leadRow locator would look for a whole sidebar inside Leads.
  await expect(
    body.locator(`[data-team-sidebar-section="leads"] ${leadRowCss}`),
    `${round}: the lead's row under Leads`
  ).toHaveCount(1)
  await leadRow.click()
  await expectRightTab(page, 'agent', `${round}: back to the lead's project`)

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
  const projects: Projects = {
    ...(await orcaPage.evaluate(() => {
      const state = window.__store!.getState()
      const lead = state.getKnownWorktreeById(state.activeWorktreeId!)!.repoId
      return { lead, leadName: state.repos.find((repo) => repo.id === lead)!.displayName }
    })),
    plain: await addProjectWithoutLead(orcaPage)
  }

  await walk(orcaPage, 'fresh', projects, testInfo)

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
  // Why 10 s, under the panel's 20 s read: the host lists the lead again once this window's panes are back.
  await expect(
    orcaPage.locator('[data-team-sidebar] [data-team-sidebar-agent]').first(),
    'after a reload the team draws once the panes are back, not at the next 20 s read'
  ).toBeVisible({ timeout: 10_000 })
  await walk(orcaPage, 'reloaded', projects, testInfo)
})
