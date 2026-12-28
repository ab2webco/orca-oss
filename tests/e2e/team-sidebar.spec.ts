/**
 * ORCA-1652: the experimental Team sidebar. A real lead, a real member worktree and a real owner
 * question drive it; members on other hosts and the merge queue are laid over the real game.state.
 */
import type { Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { createStdinLoggingAgent } from './helpers/game-member-stdin-agent'
import { writeSettings } from './helpers/settings-write'
import {
  addProjectWithoutLead,
  clickTeamSidebarProject
} from './helpers/team-sidebar-project-without-lead'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import {
  CAPTURE,
  FULL_TEAM,
  LONG_NAME,
  ONE_MEMBER,
  PANEL_WIDTHS,
  QUEUE,
  SMALL_TEAM,
  captureWindow,
  capturePanel,
  captureRightPanel,
  installTeamSidebarSeed,
  setTeamSidebarSeed
} from './helpers/team-sidebar-seed'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { RuntimeTerminalListResult } from '../../src/shared/runtime-types'

const LONG_PROJECT = 'orca-oss-with-a-project-name-long-enough-to-truncate'

async function createBareWorktree(page: Page, client: RuntimeClient, name: string) {
  const id = await page.evaluate(async (branch) => {
    const state = window.__store!.getState()
    const active = state.getKnownWorktreeById(state.activeWorktreeId!)!
    return (await state.createWorktree(active.repoId, branch)).worktree.id
  }, name)
  await expect
    .poll(() =>
      client.call('worktree.show', { worktree: `id:${id}` }).then(
        () => true,
        () => false
      )
    )
    .toBe(true)
  return id
}

test('the Team sidebar leads with the team and its right sidebar follows the selection', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(CAPTURE ? 900_000 : 420_000)
  const agent = createStdinLoggingAgent()
  try {
    await waitForSessionReady(orcaPage)
    const worktreeId = await waitForActiveWorktree(orcaPage)
    await ensureTerminalVisible(orcaPage)
    await waitForActivePanePtyId(orcaPage)
    const pane = await waitForActivePaneHookDescriptor(orcaPage)
    await installTeamSidebarSeed(electronApp)
    await writeSettings(orcaPage, {
      uiLanguage: 'en',
      defaultTuiAgent: 'codex',
      agentCmdOverrides: { codex: agent.command },
      agentDefaultArgs: { codex: '' }
    })
    await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarOpen(false))
    const rail = orcaPage.locator('[data-team-sidebar-rail]')
    const body = orcaPage.locator('[data-team-sidebar]')
    const workspaces = orcaPage.locator('[data-worktree-sidebar]')

    // The rail is the only layout; with no lead running it opens on Workspaces, without the old nav block.
    await expect(rail).toBeVisible()
    await expect(workspaces).toBeVisible()
    await expect(body).toHaveCount(0)
    await expect(rail.locator('[data-team-rail="workspaces"]')).toHaveAttribute(
      'aria-current',
      'page'
    )
    await expect(
      orcaPage.locator('[data-contextual-tour-target="sidebar-navigation"]')
    ).toHaveCount(0)
    await expect(rail.locator('[data-team-rail="help"]')).toHaveCount(0)
    await expect(rail.locator('[data-team-rail="settings"]')).toBeVisible()
    await rail.locator('[data-team-rail="team"]').click()
    await expect(body).toBeVisible()
    await expect(workspaces).toHaveCount(0)
    // Why: the Workspace board has one home, the Workspaces header (ORCA-1652).
    await expect(orcaPage.locator('[data-workspace-board-trigger]')).toHaveCount(0)

    // No lead yet: the empty state offers a way to start one. The only project is the open one,
    // which the header names, so no Projects list repeats it (ORCA-1783).
    const notice = body.locator('[data-team-sidebar-notice]')
    await expect(notice).toContainText('No lead in this project')
    await expect(body.locator('[data-team-sidebar-open-project]')).not.toBeEmpty()
    await expect(body.locator('[data-team-sidebar-section="projects"]')).toHaveCount(0)
    await capturePanel(orcaPage, 'empty', testInfo)

    // A lead whose game.state read answers late and then fails: loading, then the error with Retry.
    await setTeamSidebarSeed(electronApp, { agents: [], project: null, fail: true, delayMs: 6_000 })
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
    await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarOpen(false))
    const loading = body.locator('[data-team-sidebar-loading]')
    const failed = notice.filter({ hasText: 'The team could not be read' })
    await expect(loading.or(failed)).toBeVisible({ timeout: 60_000 })
    if (await loading.isVisible()) {
      await capturePanel(orcaPage, 'loading', testInfo)
    }
    await expect(failed).toBeVisible({ timeout: 60_000 })
    await expect(failed.getByRole('button', { name: 'Retry' })).toBeVisible()
    await capturePanel(orcaPage, 'error', testInfo)

    // Why open the Team tab: the model shows loading only while a shown panel opens, and the read still waits 6 s.
    await orcaPage.evaluate(() => {
      const state = window.__store!.getState()
      state.setRightSidebarTab('team')
      state.setRightSidebarOpen(true)
    })
    await expect(loading).toBeVisible({ timeout: 10_000 })
    await capturePanel(orcaPage, 'loading', testInfo)
    await expect(failed).toBeVisible({ timeout: 60_000 })
    await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarOpen(false))

    // One member.
    // Why no Retry click: the seed swap re-reads at once, which already settles the error.
    await setTeamSidebarSeed(electronApp, { agents: ONE_MEMBER, project: null })
    const agents = body.locator('[data-team-sidebar-agent]')
    await expect
      .poll(() => agents.count(), { timeout: 120_000, message: 'the team never drew' })
      .toBe(2)
    await capturePanel(orcaPage, 'team1', testInfo)

    // A real member in its own worktree, beside members on other hosts and the merge queue.
    await client.call('game.ownerAsk', {
      worktreeId,
      terminalHandle: lead,
      ticket: 'ORCA-1652',
      question: 'Ship the Team sidebar to the lab build?',
      options: ['Yes', 'Not yet']
    })
    const run = await client.call<{ run: { id: string } }>('orchestration.runCreate', {
      objective: 'Team sidebar',
      from: lead
    })
    const memberWorktreeId = await createBareWorktree(orcaPage, client, 'orca-1653')
    const task = await client.call<{ task: { id: string } }>('orchestration.taskCreate', {
      spec: 'Work on ORCA-1653',
      taskTitle: 'Clover · ORCA-1653',
      run: run.result.run.id,
      callerTerminalHandle: lead
    })
    const started = await client.call<{
      effects: { kind: string; role?: string; id?: string }[]
    }>('orchestration.workerStart', {
      task: task.result.task.id,
      from: lead,
      worktree: `id:${memberWorktreeId}`,
      displayName: 'Clover · ORCA-1653',
      agent: 'codex',
      timeoutMs: 20_000,
      game: true
    })
    const handle = started.result.effects.find(
      (effect) => effect.kind === 'terminal' && effect.role === 'agent'
    )?.id
    const listed = await client.call<RuntimeTerminalListResult>('terminal.list')
    const terminal = listed.result.terminals.find((one) => one.handle === handle)
    expect(terminal, 'the member terminal is not listed').toBeTruthy()
    const memberPaneKey = `${terminal!.tabId}:${terminal!.leafId}`
    await setTeamSidebarSeed(electronApp, { agents: SMALL_TEAM, project: QUEUE })
    await expect
      .poll(
        async () => {
          await emitCodexHookStatus(endpoint, {
            paneKey: memberPaneKey,
            worktreeId: memberWorktreeId,
            state: 'working',
            prompt: 'Work'
          })
          return agents.count()
        },
        { timeout: 120_000, message: 'the real member never joined the Team sidebar' }
      )
      .toBe(5)
    await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarOpen(false))
    const needsYou = body.locator('[data-team-sidebar-needs-you-line]')
    await expect(needsYou).toContainText('Ship the Team sidebar to the lab build?')
    // Why measured: a button sizes to its text, and the owner's question ran out of the panel.
    const spill = await needsYou.evaluate((node) => {
      const panel = node.closest('[data-team-sidebar]')!.getBoundingClientRect()
      return node.getBoundingClientRect().right - panel.right
    })
    expect(spill, 'the Needs you line runs out of the panel').toBeLessThanOrEqual(0)
    // This machine first, then imac, then m1, which reads offline.
    await expect(body.locator('[data-team-sidebar-host]')).toHaveCount(3)
    await expect(body.locator('[data-team-sidebar-host]').nth(2)).toContainText('Offline')
    // The queue lives on the lead's Home; the left keeps its count and the way there (ORCA-1652).
    await expect(body.locator('[data-team-queue]')).toHaveCount(0)
    await expect(body.locator('[data-team-sidebar-queue-link]')).toContainText('2')
    await capturePanel(orcaPage, 'team', testInfo)

    // The real member: its worktree opens, the right sidebar becomes the member's own Home, as
    // upstream's bot view does, and the Team view keeps the lead's team and question.
    const realRow = body.locator(`[data-team-sidebar-agent="${memberPaneKey}"]`)
    await realRow.click()
    await expect
      .poll(() =>
        orcaPage.evaluate(() => {
          const s = window.__store!.getState()
          return `${s.activeWorktreeId}|${s.rightSidebarOpen}:${s.rightSidebarTab}`
        })
      )
      .toBe(`${memberWorktreeId}|true:agent`)
    await expect(realRow).toHaveAttribute('data-current', 'true')
    const home = orcaPage.locator('[data-agent-home]')
    await expect(home).toHaveAttribute('data-agent-home-role', 'member')
    await expect(home.locator('[data-agent-home-header]')).toContainText('ORCA-1653')
    // The strip leads with the member's own tabs, then the other built-ins.
    const tabs = orcaPage.locator('[data-right-sidebar-tab]')
    await expect(tabs.first()).toHaveAttribute('data-right-sidebar-tab', 'agent')
    // Bandeja and PRs follow Home; Connectors stays hidden until per-member grants land (ORCA-1669).
    await expect(tabs.nth(1)).toHaveAttribute('data-right-sidebar-tab', 'agent-inbox')
    await expect(tabs.nth(2)).toHaveAttribute('data-right-sidebar-tab', 'agent-prs')
    await expect(orcaPage.locator('[data-right-sidebar-tab="agent-connectors"]')).toHaveCount(0)
    await expect(orcaPage.locator('[data-right-sidebar-tab="agent"]')).toHaveAttribute(
      'aria-current',
      'page'
    )
    await expect(home.locator('[data-agent-home-section="work"]')).toBeVisible()
    await expect(agents).toHaveCount(5)
    await expect(needsYou).toContainText('Ship the Team sidebar to the lab build?')
    await captureWindow(orcaPage, 'window-member-selected', testInfo)
    await captureRightPanel(orcaPage, 'member-home', testInfo)

    // Connectors is hidden until ORCA-1669 part 2; its pane keeps its own unit tests.
    // Chats and Files say whose workspace they read.
    await orcaPage.locator('[data-right-sidebar-tab="vault"]').click()
    await expect(orcaPage.locator('[data-agent-scope="vault"]')).toContainText('Clover')
    await orcaPage.locator('[data-right-sidebar-tab="agent"]').click()
    await expect(home).toHaveAttribute('data-agent-home-role', 'member')

    // A member on another host has no worktree here: its Home still opens, and Files says plainly
    // that this window does not hold its workspace instead of showing another one's files.
    const remoteRow = body.locator('[data-team-sidebar-agent="seed:1141"]')
    await remoteRow.click()
    await expect(remoteRow).toHaveAttribute('data-current', 'true')
    await expect(home.locator('[data-agent-home-header]')).toContainText('ORCA-1141')
    await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarTab('explorer'))
    await expect(orcaPage.locator('[data-agent-scope-missing="explorer"]')).toContainText('imac')
    await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarTab('agent'))
    await captureRightPanel(orcaPage, 'remote-member-home', testInfo)

    // The lead's Home: its questions and what each member is doing now; the by-host list and the
    // project stay on the left, so the Home never repeats them (ORCA-1652).
    await body.locator('[data-team-sidebar-agent]').first().click()
    await expect(home).toHaveAttribute('data-agent-home-role', 'lead')
    await expect(
      home.locator('[data-agent-home-section="now"] [data-agent-home-member]')
    ).toHaveCount(4)
    await expect(home.locator('[data-agent-home-host]')).toHaveCount(0)
    // One line says something waits; the question itself is in Bandeja, its one home.
    await expect(home.locator('[data-agent-home-needs-you-line]')).toBeVisible()
    await expect(home.locator('[data-agent-home-section="project"]')).toHaveCount(0)
    await captureRightPanel(orcaPage, 'lead-home', testInfo)
    await home.locator('[data-agent-home-needs-you-line]').click()
    await expect(
      orcaPage.locator('[data-team-inbox] [data-team-inbox-part="pending"]')
    ).toContainText('Ship the Team sidebar to the lab build?')
    await captureRightPanel(orcaPage, 'bandeja-pending', testInfo)
    await orcaPage.locator('[data-right-sidebar-tab="agent"]').click()
    await expect(home).toHaveAttribute('data-agent-home-role', 'lead')
    // Opening another workspace lets the agent go: the strip is the normal one again.
    await orcaPage.evaluate(
      (id) => window.__store!.getState().setActiveWorktree(id),
      memberWorktreeId
    )
    await expect(tabs.first()).not.toHaveAttribute('data-right-sidebar-tab', 'agent')
    await expect(orcaPage.locator('[data-right-sidebar-tab="agent"]')).toHaveCount(0)

    // The open project is the team on top, not a row in Projects (ORCA-1783): its lead row opens
    // its Home. A project without a lead shows its files.
    const leadRepoId = await orcaPage.evaluate(
      (id) => window.__store!.getState().getKnownWorktreeById(id)!.repoId,
      worktreeId
    )
    await expect(body.locator(`[data-team-sidebar-project="${leadRepoId}"]`)).toHaveCount(0)
    await body.locator('[data-team-sidebar-section="team"] [data-sidebar-team-row="lead"]').click()
    await expect(home).toHaveAttribute('data-agent-home-role', 'lead')
    await clickTeamSidebarProject(body, await addProjectWithoutLead(orcaPage))
    await expect
      .poll(() => orcaPage.evaluate(() => window.__store!.getState().rightSidebarTab))
      .toBe('explorer')
    await captureRightPanel(orcaPage, 'project', testInfo)

    // The + menu follows the selection: a project offers a workspace in it, not a ticket.
    await body.locator('[data-team-sidebar-add]').click()
    const menu = orcaPage.getByRole('menu')
    await expect(menu.getByRole('menuitem', { name: 'New workspace' })).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: 'Start from a ticket' })).toHaveCount(0)
    await orcaPage.keyboard.press('Escape')
    // Why wait: a menu still in its exit animation reads the next + press as a click outside it.
    await expect(menu).toHaveCount(0)
    // Back to the lead's project from Leads, where a project with a lead is listed (ORCA-1783); another
    // workspace active again, so the lead's row below proves it opens the lead's worktree.
    const leadRepoName = await orcaPage.evaluate(
      (id) => window.__store!.getState().repos.find((repo) => repo.id === id)!.displayName,
      leadRepoId
    )
    await body.locator('[data-team-sidebar-lead]').filter({ hasText: leadRepoName }).click()
    // Its team row names the open project now, so the header leaves it out (ORCA-1783).
    await expect(body.locator(`[data-team-sidebar-team="${leadRepoName}"]`)).toHaveCount(1)
    await expect(body.locator('[data-team-sidebar-open-project]')).toBeEmpty()
    await orcaPage.evaluate(
      (id) => window.__store!.getState().setActiveWorktree(id),
      memberWorktreeId
    )
    await body.locator('[data-team-sidebar-agent]').first().click()
    // The lead's row opens the lead's worktree.
    await expect
      .poll(() => orcaPage.evaluate(() => window.__store!.getState().activeWorktreeId))
      .toBe(worktreeId)
    await body.locator('[data-team-sidebar-add]').click()
    await expect(menu.getByRole('menuitem', { name: 'Start from a ticket' })).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: 'Go to lead' })).toBeVisible()
    await captureWindow(orcaPage, 'window-add-menu-lead', testInfo)
    await orcaPage.keyboard.press('Escape')

    // Twelve members on four hosts, long names and a long project name, at every panel width.
    const repoId = await orcaPage.evaluate(
      (id) => window.__store!.getState().getKnownWorktreeById(id)!.repoId,
      worktreeId
    )
    await orcaPage.evaluate(
      ({ id, name }) => window.__store!.getState().updateRepo(id, { displayName: name }),
      { id: repoId, name: LONG_PROJECT }
    )
    await setTeamSidebarSeed(electronApp, { agents: FULL_TEAM, project: QUEUE })
    await expect.poll(() => agents.count(), { timeout: 60_000 }).toBe(14)
    await expect(body.locator('[data-team-sidebar-agent="seed:1700"]')).toContainText(LONG_NAME)
    // The open project shows once, on its team row, not in the header or Projects (ORCA-1783).
    await expect(body.locator(`[data-team-sidebar-team="${LONG_PROJECT}"]`)).toHaveCount(1)
    await expect(body.locator('[data-team-sidebar-open-project]')).toBeEmpty()
    for (const width of PANEL_WIDTHS) {
      await orcaPage.evaluate((w) => window.__store!.getState().setSidebarWidth(w), width)
      const fit = await body.evaluate((node) => {
        const rows = [...node.querySelectorAll('[data-team-sidebar-agent]')]
        const outside = rows.some((row) => {
          const box = row.getBoundingClientRect()
          const name = row.querySelector('[data-team-row-part="name"]')!.getBoundingClientRect()
          return name.right > box.right + 0.5
        })
        const long = node.querySelector('[data-team-sidebar-agent="seed:1700"] b')!
        return { outside, longCut: long.scrollWidth > long.clientWidth }
      })
      expect(fit.outside, `a member name leaves its row at ${width}px`).toBe(false)
      if (width === 220) {
        expect(fit.longCut, 'the long name is not truncated at 220px').toBe(true)
      }
    }
    await capturePanel(orcaPage, 'team12-long', testInfo)

    // One click switches view and leaves exactly one item marked, as upstream's rail does.
    const current = rail.locator('[aria-current="page"]')
    for (const id of ['tasks', 'automations', 'team', 'team']) {
      await rail.locator(`[data-team-rail="${id}"]`).click()
      await expect(current).toHaveCount(1)
      await expect(current).toHaveAttribute('data-team-rail', id)
    }
    await expect(body).toBeVisible()
    // More always stays: it is where every entry is put on the rail or taken off it.
    await expect(rail.locator('[data-team-rail="more"]')).toHaveCount(1)
    await writeSettings(orcaPage, { experimentalAgentDashboardPopout: true })
    await rail.locator('[data-team-rail="more"]').click()
    await expect(orcaPage.locator('[data-team-rail-more]')).toBeVisible()
    await orcaPage.keyboard.press('Escape')
    await expect(orcaPage.locator('[data-team-rail-more]')).toHaveCount(0)

    // The rail honours Hide from sidebar, as the old nav did.
    await writeSettings(orcaPage, { showTasksButton: false })
    await expect(rail.locator('[data-team-rail="tasks"]')).toHaveCount(0)
    await writeSettings(orcaPage, { showTasksButton: true })

    // Workspaces shows projects and their workspaces only; the old nav lives in the rail now.
    await rail.locator('[data-team-rail="workspaces"]').click()
    await expect(workspaces).toBeVisible()
    await expect(body).toHaveCount(0)
    await expect(
      orcaPage.locator('[data-contextual-tour-target="sidebar-navigation"]')
    ).toHaveCount(0)
    await captureWindow(orcaPage, 'window-workspaces-view', testInfo)
    await orcaPage.locator('[data-workspace-board-trigger]').click()
    await expect(orcaPage.locator('.workspace-kanban-sheet-content')).toBeVisible()
    const edges = await orcaPage.evaluate(() => ({
      panel: document.querySelector('[data-worktree-sidebar-root]')!.getBoundingClientRect().right,
      board: document.querySelector('.workspace-kanban-sheet-content')!.getBoundingClientRect().left
    }))
    expect(
      Math.abs(edges.board - edges.panel),
      'the board does not start at the panel edge'
    ).toBeLessThan(2)
    await captureWindow(orcaPage, 'window-workspaces-board', testInfo)
    await orcaPage.keyboard.press('Escape')
    await rail.locator('[data-team-rail="team"]').click()
    await expect(body).toBeVisible()
  } finally {
    agent.dispose()
  }
})
