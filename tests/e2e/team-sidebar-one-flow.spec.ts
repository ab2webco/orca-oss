/**
 * ORCA-1783: the owner tried Team with one project and saw things repeat with no flow. One project,
 * nine projects on two hosts with a working member and a question, no workspace open, and a narrow
 * window: the open project shows once, nothing is drawn twice, and every project stays reachable.
 * ORCA_E2E_CAPTURE=1 saves the panel at 220, 280 and 500 px in light and dark.
 */
import type { ElectronApplication, Locator, Page, TestInfo } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { writeSettings } from './helpers/settings-write'
import { setTheme } from './helpers/settings-window'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { startLead } from './helpers/team-sidebar-lead'
import { addProjectWithoutLead } from './helpers/team-sidebar-project-without-lead'
import { agentHome } from './helpers/agent-home'
import {
  CAPTURE,
  SMALL_TEAM,
  captureWindow,
  capturePanel,
  installTeamSidebarSeed,
  setTeamSidebarSeed
} from './helpers/team-sidebar-seed'
import { teamLocalHostLabel } from './helpers/team-local-host-label'

const DAY = 24 * 60 * 60 * 1000
// Why these: four on this computer and four on the paired m1, beside the open project.
const LOCAL = ['orca-sonar', 'docs', 'billing-api', 'zeta']
const ON_M1 = ['tambora-web', 'helpdesk', 'mobile-app', 'cineco']
const PALETTE = 'Search chats, terminals, worktrees, settings, and actions...'

/** The local host's game.leads also lists a lead for tambora-web, on m1. */
async function seedOtherLead(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    type Call = (event: unknown, args: { method: string }) => Promise<unknown>
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Call> })._invokeHandlers
    const real = handlers.get('runtime:call')!
    ipcMain.removeHandler('runtime:call')
    ipcMain.handle('runtime:call', async (event, args: { method: string }) => {
      const response = (await real(event, args)) as { result?: Record<string, unknown[]> }
      if (args.method === 'game.leads' && response?.result) {
        response.result.leads = [
          ...(response.result.leads ?? []),
          {
            handle: 'term_seed_tambora',
            project: 'tambora-web',
            label: 'Robin',
            since: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
            paneKey: 'seed-tambora-tab:00000000-0000-4000-8000-000000000091',
            worktreeId: 'wt-tambora-web'
          }
        ]
      }
      return response
    })
  })
}

/** Eight projects beside the open one, each a copy of its repo under its own id and host. */
async function seedProjects(page: Page): Promise<void> {
  await page.evaluate(
    ({ local, onM1, day }) => {
      const store = window.__store!
      const state = store.getState()
      const active = state.getKnownWorktreeById(state.activeWorktreeId!)!
      const repo = state.repos.find((one) => one.id === active.repoId)!
      const now = Date.now()
      const repos = [...state.repos]
      const worktreesByRepo: Record<string, unknown[]> = { ...state.worktreesByRepo }
      ;[...local, ...onM1].forEach((name, index) => {
        const id = `e2e-project-${name}`
        repos.push({
          ...repo,
          id,
          displayName: name,
          path: `/tmp/e2e-projects/${name}`,
          ...(onM1.includes(name) ? { executionHostId: 'ssh:m1' } : {})
        })
        // Why these ages: the first three in the last week, the rest older, so Others folds them.
        const age = index < 3 ? (index + 1) * day : (12 + index) * day
        worktreesByRepo[id] = [
          {
            ...active,
            id: `wt-${name}`,
            repoId: id,
            path: `/tmp/e2e-projects/${name}`,
            displayName: 'main',
            lastActivityAt: now - age
          }
        ]
      })
      store.setState({ repos, worktreesByRepo } as never)
    },
    { local: LOCAL, onM1: ON_M1, day: DAY }
  )
}

/** An agent in a seeded project's workspace: helpdesk asks the person, docs works. */
async function seedAgent(
  page: Page,
  paneKey: string,
  state: 'working' | 'blocked',
  worktreeId: string
) {
  await page.evaluate(
    ({ paneKey, state, worktreeId }) => {
      const now = Date.now()
      window
        .__store!.getState()
        .setAgentStatus(
          paneKey,
          { state, prompt: 'Work', agentType: 'claude', lastAssistantMessage: 'Work' },
          'Work',
          { updatedAt: now, stateStartedAt: now - 4 * 60_000 },
          { worktreeId }
        )
    },
    { paneKey, state, worktreeId }
  )
}

const projectRow = (body: Locator, name: string) =>
  body.locator(`[data-team-sidebar-project-row="${name}"]`)

/** The start action reads whole, in one line or wrapped, at the default and the narrowest width. */
async function expectStartWorkWhole(page: Page, body: Locator, text: string): Promise<void> {
  const start = body.locator('[data-team-sidebar-start-work]')
  for (const width of [280, 220]) {
    await page.evaluate((w) => window.__store!.getState().setSidebarWidth(w), width)
    await expect(start).toHaveText(text)
    const cut = await start.evaluate((node) => {
      const line = node.parentElement!.getBoundingClientRect()
      return node.scrollWidth > node.clientWidth || node.getBoundingClientRect().right > line.right
    })
    expect(cut, `"${text}" is cut at ${width} px`).toBe(false)
  }
  await page.evaluate(() => window.__store!.getState().setSidebarWidth(280))
}

/** The panel in English, then in Spanish, at each capture width and theme. */
async function captureBothLanguages(page: Page, name: string, testInfo: TestInfo): Promise<void> {
  await capturePanel(page, name, testInfo)
  if (CAPTURE) {
    await writeSettings(page, { uiLanguage: 'es' })
    await capturePanel(page, `${name}-es`, testInfo)
    await writeSettings(page, { uiLanguage: 'en' })
  }
}

/** What the panel says, per line, for the duplicate read in the report. */
async function panelText(body: Locator): Promise<string> {
  return body.evaluate((node) => (node as HTMLElement).innerText)
}

test('Team shows the open project once, nothing twice, and every project in reach', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(CAPTURE ? 900_000 : 300_000)
  await waitForSessionReady(orcaPage)
  await writeSettings(orcaPage, { uiLanguage: 'en' })
  await orcaPage.setViewportSize({ width: 1440, height: 900 })
  await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarOpen(false))
  await installTeamSidebarSeed(electronApp)
  await startLead(electronApp, orcaPage)
  const openWorktree = await waitForActiveWorktree(orcaPage)
  const openName = await orcaPage.evaluate((id) => {
    const s = window.__store!.getState()
    const repoId = s.getKnownWorktreeById(id)!.repoId
    return s.repos.find((repo) => repo.id === repoId)!.displayName
  }, openWorktree)

  const rail = orcaPage.locator('[data-team-sidebar-rail]')
  const body = orcaPage.locator('[data-team-sidebar]')
  await rail.locator('[data-team-rail="team"]').click()
  const team = body.locator('[data-team-sidebar-section="team"]')

  // 1. One project and a lead with no agents: its team row names it, once, one team block, one line
  // with the action that starts work, and no Projects list, host or shortcut keys drawn.
  await expect(team).toBeVisible({ timeout: 60_000 })
  // Why: starting the lead opens its Home on the right, which then holds the start action (finding B).
  await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarOpen(false))
  // Why the header is empty: the team's row names the project, once (ORCA-1783).
  await expect(body.locator(`[data-team-sidebar-team="${openName}"]`)).toHaveCount(1)
  await expect(body.locator('[data-team-sidebar-open-project]')).toBeEmpty()
  await expect(team.locator('h3')).toHaveCount(0)
  // Only the action: the missing rows already say there are no agents (ORCA-1783 finding A).
  await expect(body.locator('[data-team-sidebar-no-agents]')).toHaveText('Start from a ticket')
  await expectStartWorkWhole(orcaPage, body, 'Start from a ticket')
  await writeSettings(orcaPage, { uiLanguage: 'es' })
  await expectStartWorkWhole(orcaPage, body, 'Empezar desde un ticket')
  await writeSettings(orcaPage, { uiLanguage: 'en' })
  await expect(body.locator('[data-team-sidebar-section="projects"]')).toHaveCount(0)
  await expect(body.locator('[data-team-sidebar-section="leads"]')).toHaveCount(0)
  await expect(body.locator('[data-team-sidebar-host-header]')).toHaveCount(0)
  const leadRow = team.locator('[data-sidebar-team-row="lead"]')
  // Why the project first: the team row names its project; the game look adds the lead's name,
  // or its role while it has none.
  await expect(leadRow.locator('[data-team-row-part="project"]')).toHaveText(openName)
  const leadName = leadRow.locator('[data-team-row-part="name"]')
  if ((await leadName.count()) > 0) {
    await expect(leadName).toHaveText(/^(Lead|Alfred)$/)
  }
  await expect(leadRow.locator('[data-game-lead-crown]')).toHaveCount(0)
  await expect(leadRow.locator('[data-team-row-part="kind"]')).toHaveCount(0)
  // One owner question: the Needs you line and the rail badge say it; the lead row keeps a plain
  // state, with neither the question nor a second ? mark on its face (ORCA-1783).
  await expect(body.locator('[data-team-sidebar-needs-you-line]')).toHaveCount(1)
  await expect(rail.locator('[data-team-rail="team"] [data-team-rail-badge]')).toHaveText('1')
  await expect(leadRow).not.toContainText(/Question on|Waiting for you/)
  await expect(leadRow.locator('[data-status-glyph="question"]')).toHaveCount(0)
  await expect(body).not.toContainText(/Ctrl|⌘|This computer|Este equipo/)
  // The working lead counts on the line above its team, which names no project its row names.
  await expect(body.locator('[data-team-sidebar-working-now] > button')).toHaveText('1 working')
  // The lead row's tooltip names Go to the lead with its keys, never drawn beside it.
  await leadRow.hover()
  await expect(orcaPage.getByRole('tooltip').filter({ hasText: 'Go to the lead' })).toBeVisible()
  await orcaPage.mouse.move(1200, 600)
  testInfo.annotations.push({ type: 'one-project', description: await panelText(body) })
  await captureBothLanguages(orcaPage, '1-one-project', testInfo)

  // The lead's Home on the right offers the same start action; while it shows, the left leaves its
  // own out, and takes it back when the Home closes (ORCA-1783 finding B).
  await orcaPage.evaluate(() => {
    const s = window.__store!.getState()
    s.setRightSidebarOpen(true)
    s.setRightSidebarTab('agent')
  })
  await leadRow.click()
  await expect(agentHome(orcaPage).locator('[data-agent-home-empty="members"]')).toBeVisible({
    timeout: 30_000
  })
  await expect(body.locator('[data-team-sidebar-start-work]')).toHaveCount(0)
  await expect(orcaPage.getByRole('button', { name: 'Start from a ticket' })).toHaveCount(1)
  await orcaPage.mouse.move(1200, 600)
  await captureWindow(orcaPage, '1-one-project-home-open', testInfo)
  await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarOpen(false))
  await expect(body.locator('[data-team-sidebar-start-work]')).toBeVisible()

  // 2. Nine projects on two hosts, a working member, a member waiting on m1 and an open question.
  await setTeamSidebarSeed(electronApp, { agents: SMALL_TEAM, project: null })
  await seedOtherLead(electronApp)
  await seedProjects(orcaPage)
  await seedAgent(
    orcaPage,
    'seed-helpdesk:00000000-0000-4000-8000-000000000081',
    'blocked',
    'wt-helpdesk'
  )
  await seedAgent(orcaPage, 'seed-docs:00000000-0000-4000-8000-000000000082', 'working', 'wt-docs')
  await expect(team.locator('[data-team-sidebar-agent]')).toHaveCount(4, { timeout: 60_000 })
  await expect(body.locator('[data-team-sidebar-needs-you-line]')).toBeVisible()
  const leads = body.locator('[data-team-sidebar-section="leads"] [data-team-sidebar-lead]')
  // Why 45 s: the leads poll is 30 s.
  await expect(leads).toHaveCount(1, { timeout: 45_000 })
  await expect(leads).toContainText('tambora-web')
  // The Leads heading says what they are; a crown on each row said it again (ORCA-1783).
  await expect(leads.locator('svg.lucide-crown')).toHaveCount(0)
  // m1 is offline: its heading says so once, and its member's line does not say it again.
  const m1 = team.locator('[data-team-sidebar-host-header]').filter({ hasText: 'm1' })
  await expect(m1).toContainText('Offline')
  await expect(team).not.toContainText('Host unreachable')
  const projects = body.locator('[data-team-sidebar-section="projects"]')
  // Neither the open project nor tambora-web, whose lead row opens it, is listed again.
  await expect(projects.locator('h3')).toHaveText('Projects7')
  await expect(projectRow(projects, openName)).toHaveCount(0)
  await expect(projectRow(projects, 'tambora-web')).toHaveCount(0)
  await expect(projects.locator('[data-team-sidebar-project-search]')).toHaveCount(0)
  await expect(projects.locator('[data-team-sidebar-project-chip]')).toHaveCount(0)
  await expect(projects.locator('[data-team-sidebar-host-filter]')).toBeVisible()
  // helpdesk needs the person, so it leads Active now ahead of docs, which only works.
  const active = projects.locator(
    '[data-team-sidebar-project-group="active"] ~ [data-team-sidebar-project-row]'
  )
  await expect(active.first()).toHaveAttribute('data-team-sidebar-project-row', 'helpdesk')
  await expect(
    projectRow(projects, 'helpdesk').locator('[data-team-sidebar-project-hosts]')
  ).toHaveText(/^m1/)
  // Only a row on another host names it; this computer's rows say nothing of the place.
  await expect(projectRow(projects, 'docs')).not.toContainText('This computer')
  await expect(body.locator('[data-team-sidebar-host-header]')).toHaveCount(3)
  // docs works and is listed under Active now, so the Working now line counts it without naming it.
  const workingNow = body.locator('[data-team-sidebar-working-now] > button')
  await expect(workingNow).toHaveText(/^\d+ working$/)
  await expect(
    projectRow(projects, 'docs').locator('[data-team-sidebar-project-working]')
  ).toBeVisible()
  testInfo.annotations.push({ type: 'nine-projects', description: await panelText(body) })
  // In Spanish this machine is Esta computadora (Esta Mac on a Mac), never Este equipo ("this team").
  await writeSettings(orcaPage, { uiLanguage: 'es' })
  await expect(body).toContainText(teamLocalHostLabel('es'))
  await expect(body).not.toContainText('Este equipo')
  // The rail relabels with the panel; its names stayed English after a switch to Spanish.
  await expect(rail.locator('[data-team-rail="team"]')).toHaveAttribute('aria-label', 'Equipo')
  await expect(rail.locator('[data-team-rail="workspaces"]')).toHaveAttribute(
    'aria-label',
    'Espacios de trabajo'
  )
  testInfo.annotations.push({ type: 'nine-projects-es', description: await panelText(body) })
  await writeSettings(orcaPage, { uiLanguage: 'en' })
  await captureBothLanguages(orcaPage, '2-nine-projects', testInfo)

  // 3. No workspace open: no false "No lead in this project", and every project is a lead row or
  // a project row.
  await orcaPage.evaluate(() => window.__store!.getState().setActiveWorktree(null))
  await expect(body.locator('[data-team-sidebar-open-project]')).toBeEmpty()
  await expect(body.locator('[data-team-sidebar-no-lead]')).toHaveCount(0)
  await expect(body).not.toContainText('No lead in')
  // Other projects' questions read as questions, not as a second Others group of projects.
  await expect(body).not.toContainText('Other projects')
  await expect(leads).toHaveCount(2)
  const others = projects.locator('button[data-team-sidebar-project-group="others"]')
  if ((await others.getAttribute('aria-expanded')) === 'false') {
    await others.click()
  }
  const listed = await projects
    .locator('[data-team-sidebar-project-row]')
    .evaluateAll((rows) => rows.map((row) => row.getAttribute('data-team-sidebar-project-row')))
  const leadText = await leads.allInnerTexts()
  const reachable = [...ON_M1, ...LOCAL, openName].filter(
    (name) => listed.includes(name) || leadText.some((text) => text.includes(name))
  )
  expect(reachable).toHaveLength(9)
  testInfo.annotations.push({ type: 'no-workspace', description: await panelText(body) })
  await captureBothLanguages(orcaPage, '3-no-workspace', testInfo)

  // 4. A narrow window: back on the lead's project, the panel at its 220 px minimum.
  await orcaPage.evaluate((id) => window.__store!.getState().setActiveWorktree(id), openWorktree)
  await expect(body.locator(`[data-team-sidebar-team="${openName}"]`)).toHaveCount(1)
  await expect(body.locator('[data-team-sidebar-open-project]')).toBeEmpty()
  await expect(projects.locator('h3')).toHaveText('Projects7')
  await orcaPage.setViewportSize({ width: 900, height: 700 })
  await orcaPage.evaluate(() => window.__store!.getState().setSidebarWidth(220))
  const spill = await body.evaluate((node) => {
    const panel = node.getBoundingClientRect()
    return [...node.querySelectorAll('button, h3')].some(
      (one) => one.getBoundingClientRect().right > panel.right + 0.5
    )
  })
  expect(spill, 'a control runs out of the panel at 220 px').toBe(false)
  // A member's name wins over its PR chip at 220 px: the chip gives way, the name is never cut.
  const cutNames = await team.evaluate((node) =>
    [...node.querySelectorAll('[data-sidebar-team-row="member"] [data-team-row-part="name"] b')]
      .filter((name) => name.scrollWidth > name.clientWidth)
      .map((name) => name.textContent)
  )
  expect(cutNames, 'member names cut at 220 px').toEqual([])
  for (const language of CAPTURE ? (['en', 'es'] as const) : []) {
    await writeSettings(orcaPage, { uiLanguage: language })
    for (const theme of ['light', 'dark'] as const) {
      await setTheme(orcaPage, theme)
      const railBox = (await rail.boundingBox())!
      const panel = (await orcaPage.locator('[data-worktree-sidebar-root]').boundingBox())!
      await orcaPage.screenshot({
        animations: 'disabled',
        clip: {
          x: railBox.x,
          y: panel.y,
          width: panel.x + panel.width - railBox.x,
          height: panel.height
        },
        path: testInfo.outputPath(`4-narrow-220${language === 'es' ? '-es' : ''}-${theme}.png`)
      })
    }
  }
  await writeSettings(orcaPage, { uiLanguage: 'en' })

  // 5. The rail's Search finds a project by name and opens it, as its row does. Last, since adding
  // a real project reloads the repo list and drops the seeded ones.
  const plainRepoId = await addProjectWithoutLead(orcaPage)
  const plainName = await orcaPage.evaluate(
    (id) => window.__store!.getState().repos.find((repo) => repo.id === id)!.displayName,
    plainRepoId
  )
  await rail.locator('[data-team-rail="search"]').click()
  const palette = orcaPage.getByRole('dialog', { name: 'Jump to...' })
  await palette.getByPlaceholder(PALETTE).fill(plainName)
  const hit = palette.locator('[cmdk-item][data-value^="project:"]').filter({ hasText: plainName })
  await expect(hit).toBeVisible()
  await hit.click()
  await expect(palette).toHaveCount(0)
  await expect(body.locator('[data-team-sidebar-open-project]')).toHaveText(plainName, {
    timeout: 30_000
  })
  // A project on the paired host is found by name too.
  await rail.locator('[data-team-rail="search"]').click()
  await palette.getByPlaceholder(PALETTE).fill('mobile-app')
  await expect(
    palette.locator('[cmdk-item][data-value^="project:"]').filter({ hasText: 'mobile-app' })
  ).toBeVisible()
  await orcaPage.keyboard.press('Escape')
})
