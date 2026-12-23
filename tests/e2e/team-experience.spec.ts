/**
 * ORCA-1783: the screens a person reads to know which project has a team, where its lead runs, what
 * needs them and how to start, walked with real data: a lead here with members on three hosts, a
 * lead on a paired host, projects on several hosts, the first run, the Agent Dashboard, the new
 * workspace and new tab menus and Settings > Agents. ORCA_E2E_CAPTURE=1 saves each screen in both
 * themes for the owner's before/after review.
 */
import type { Page, TestInfo } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { writeSettings } from './helpers/settings-write'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { sendToTerminal, waitForActivePanePtyId } from './helpers/terminal'
import { startLead } from './helpers/team-sidebar-lead'
import {
  CAPTURE,
  QUEUE,
  SMALL_TEAM,
  capturePanel,
  captureProjectsHeader,
  captureRightPanel,
  captureWindow,
  installTeamSidebarSeed,
  setTeamSidebarSeed
} from './helpers/team-sidebar-seed'
import { seedPairedHostSidebar } from './helpers/paired-host-sidebar-fixture'
import {
  fakeHostThread,
  fakePairedHostAnswers,
  fakePairedHostPosts,
  installFakePairedLeadHost,
  seedFakePairedHostProject,
  setFakePairedLeadHost,
  type FakeHostLead
} from './helpers/fake-paired-lead-host'
import { expectGuidedOnboarding } from './helpers/onboarding-guided'
import { openTeamInbox, showTeamView } from './helpers/agent-home'

const HOST = {
  environmentId: 'env-mac-mini',
  name: 'mac-mini',
  repoId: 'repo-cineco',
  repoName: 'cineco',
  worktreeId: 'wt-cineco-main'
}

const minutesAgo = (minutes: number): string =>
  new Date(Date.now() - minutes * 60_000).toISOString()

function hostLead(project: string, worktreeId: string): FakeHostLead {
  return {
    handle: 'term_mini_lead',
    paneKey: 'tab-mini:1',
    worktreeId,
    project,
    label: 'Mochi',
    since: minutesAgo(95)
  }
}

const HOST_QUESTION = {
  id: 'oq_mini_1',
  ticket: 'CIN-1414',
  question: 'Deploy the new checkout to staging tonight?',
  options: ['Yes', 'Wait for QA'],
  context: null,
  askedAt: minutesAgo(12),
  answer: null
}

// Why a click outside: Escape does not reach a menu whose window the run never focused.
async function closeMenu(page: Page): Promise<void> {
  await expect(async () => {
    if ((await page.getByRole('menu').count()) > 0) {
      await page.mouse.click(1000, 600)
    }
    await expect(page.getByRole('menu')).toHaveCount(0, { timeout: 1_000 })
  }).toPass({ timeout: 10_000 })
}

/** The active terminal's top visible row, as a person reads it. */
async function topTerminalRow(page: Page, ptyId: string): Promise<string> {
  return page.evaluate((ptyId) => {
    for (const manager of window.__paneManagers?.values() ?? []) {
      for (const pane of manager.getPanes()) {
        if (pane.container.dataset.ptyId === ptyId) {
          const buffer = pane.terminal.buffer.active
          return buffer.getLine(buffer.viewportY)?.translateToString(true) ?? ''
        }
      }
    }
    return ''
  }, ptyId)
}

/**
 * Why redraw: zsh can draw its first prompt before the window takes its capture size, which leaves
 * PROMPT_SP's mark alone on line 1 on some runs, on the base too; Ctrl+L starts every capture alike.
 */
async function redrawShellPrompt(page: Page): Promise<void> {
  await ensureTerminalVisible(page)
  const ptyId = await waitForActivePanePtyId(page)
  await sendToTerminal(page, ptyId, '\x0c')
  await expect
    .poll(() => topTerminalRow(page, ptyId), {
      message: "the shell's prompt never came back to the terminal's first line"
    })
    .toMatch(/\S{2,}/)
}

/** Projects' heading as it opens, then with one host chosen, then back to every host. */
async function captureProjectsHeaderScenes(page: Page, testInfo: TestInfo): Promise<void> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await captureProjectsHeader(page, 'projects-header', testInfo)
  const pickHost = async (name: RegExp): Promise<void> => {
    await page.locator('[data-team-sidebar-host-filter]').click()
    await page.locator('[data-team-sidebar-host-option]').filter({ hasText: name }).click()
    await expect(page.getByRole('menu')).toHaveCount(0)
  }
  await pickHost(/^imac$/)
  await expect(
    page.locator('[data-sidebar-list-filters] [data-team-sidebar-host-chip]'),
    'the chosen host is not named on its own chip'
  ).toContainText('imac')
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur())
  await captureProjectsHeader(page, 'projects-host', testInfo)
  await pickHost(/^(All hosts|Todos los hosts)$/)
  // The search is an icon until asked for; open, it takes the chips' row and Esc folds it.
  await page.locator('[data-sidebar-list-search-open]').click()
  const search = page.locator('[data-sidebar-list-search]')
  await expect(search).toBeFocused()
  await search.fill('cineco')
  await captureProjectsHeader(page, 'projects-search', testInfo)
  await search.press('Escape')
  await expect(search).toHaveCount(0)
  await expect(page.locator('[data-sidebar-list-search-open]')).toBeVisible()
}

async function shot(page: Page, name: string, testInfo: TestInfo): Promise<void> {
  // Why mid-window: the status bar's tooltips sit under the bottom edge.
  await page.mouse.move(700, 500)
  await captureWindow(page, name, testInfo)
}

test.describe('ORCA-1783 team experience', () => {
  test.describe('first run', () => {
    test.use({ dismissOnboarding: false })

    test('the first run asks for one agent or a team, beside what this machine has', async ({
      orcaPage
    }, testInfo) => {
      test.setTimeout(240_000)
      await waitForSessionReady(orcaPage)
      await writeSettings(orcaPage, { uiLanguage: 'es' })
      await expectGuidedOnboarding(orcaPage)
      await orcaPage.setViewportSize({ width: 1440, height: 900 })
      const guided = orcaPage.locator('[data-onboarding-guided]')
      const counter = orcaPage.locator('[data-onboarding-counter]')
      const next = orcaPage.locator('[data-onboarding-next]')
      const state = (id: string) =>
        orcaPage
          .locator(`[data-onboarding-check="${id}"]`)
          .getAttribute('data-onboarding-check-state')
      await expect(guided).toHaveAttribute('data-onboarding-step', 'mode')
      await expect.poll(() => state('agents'), { timeout: 30_000 }).toBe('ok')
      await orcaPage.locator('[data-onboarding-mode="team"]').click()
      await expect.poll(() => state('claude'), { timeout: 30_000 }).toBe('ok')
      await shot(orcaPage, 'first-run-1', testInfo)
      await next.click()
      await expect(orcaPage.locator('[data-onboarding-preview="project"] li').first()).toBeVisible({
        timeout: 30_000
      })
      await shot(orcaPage, 'first-run-2', testInfo)
      // One agent: its project, then the agent opens where the person works.
      await orcaPage.locator('[data-onboarding-back]').click()
      await orcaPage.locator('[data-onboarding-mode="agent"]').click()
      await expect(counter, 'One agent still counts the team steps').toHaveText('1 de 2')
      await next.click()
      await expect(guided).toHaveAttribute('data-onboarding-step', 'project')
      await next.click()
      const done = orcaPage.locator('[data-onboarding-done="agent"]')
      await expect(done).toBeEnabled()
      await expect(done).toHaveText(/^Abrir \S/)
      await shot(orcaPage, 'first-run-agent', testInfo)
    })
  })

  test('a lead on a paired host, a team on three hosts, and every screen that leads to them', async ({
    electronApp,
    orcaPage
  }, testInfo) => {
    test.setTimeout(CAPTURE ? 900_000 : 420_000)
    await waitForSessionReady(orcaPage)
    await waitForActiveWorktree(orcaPage)
    await writeSettings(orcaPage, { uiLanguage: 'es', experimentalAgentDashboardPopout: true })
    await orcaPage.setViewportSize({ width: 1440, height: 900 })
    const openProject = await orcaPage.evaluate(() => {
      const state = window.__store!.getState()
      const worktree = state.getKnownWorktreeById(state.activeWorktreeId!)!
      return state.repos.find((repo) => repo.id === worktree.repoId)!.displayName
    })

    await installTeamSidebarSeed(electronApp)
    await installFakePairedLeadHost(electronApp, {
      environmentId: HOST.environmentId,
      leads: [hostLead(openProject, 'wt-elsewhere')],
      teams: [
        { handle: 'term_mini_lead', paneKey: 'tab-mini:1', members: 3, working: 2, waiting: 1 }
      ],
      questions: [],
      posts: {}
    })
    await seedPairedHostSidebar(orcaPage, {
      local: [
        {
          id: 'repo-tambora',
          displayName: 'tambora-web',
          workspaces: 2,
          activityAgeMs: 40 * 60_000
        },
        {
          id: 'repo-koombea',
          displayName: 'koombea-ci',
          workspaces: 1,
          activityAgeMs: 3 * 3_600_000
        }
      ],
      hosts: [
        {
          connectionId: 'imac',
          label: 'imac',
          repos: [
            {
              id: 'repo-backend',
              displayName: 'cineco-backend',
              workspaces: 2,
              activityAgeMs: 600_000
            }
          ]
        }
      ],
      visibleHostIds: null,
      sidebarWidth: 280
    })
    await seedFakePairedHostProject(orcaPage, HOST)
    await redrawShellPrompt(orcaPage)

    // (1) The open project's lead runs on the paired host; this window runs none.
    const view = await showTeamView(orcaPage)
    await expect(
      view.locator('[data-team-sidebar-project-lead]'),
      "the paired host's lead of this project never showed"
    ).toBeVisible({ timeout: 60_000 })
    // Why no Start here: the row names the project's one lead, so the list offers no second one.
    await expect(view.locator('[data-team-start-lead]')).toHaveCount(0)
    await capturePanel(orcaPage, 'lead-elsewhere', testInfo)
    await orcaPage.getByRole('button', { name: 'Nueva pestaña' }).first().click()
    const addMenu = orcaPage.getByRole('menu').first()
    await expect(addMenu).toBeVisible()
    await expect(
      addMenu.locator('[data-team-project-lead-go]'),
      "the + menu offers no way to this project's lead on mac-mini"
    ).toContainText('mac-mini')
    await shot(orcaPage, 'lead-elsewhere-add-menu', testInfo)
    await closeMenu(orcaPage)

    // (2) The paired host's lead moves to its own project; this window starts this project's lead.
    await setFakePairedLeadHost(electronApp, {
      leads: [hostLead(HOST.repoName, HOST.worktreeId)],
      questions: [
        {
          repoId: HOST.repoId,
          repoName: HOST.repoName,
          worktreeId: HOST.worktreeId,
          questions: [HOST_QUESTION]
        }
      ]
    })
    await startLead(electronApp, orcaPage)
    await setTeamSidebarSeed(electronApp, { agents: SMALL_TEAM, project: QUEUE })
    // Why inside the lead's card: the one list nests the team in its lead's workspace (ORCA-1783).
    const leadCard = view.locator('[data-worktree-card-team]', {
      has: orcaPage.locator('[data-sidebar-team-row="lead"]')
    })
    await expect
      .poll(
        () => leadCard.locator('[data-sidebar-team-members] [data-team-sidebar-agent]').count(),
        {
          timeout: 120_000,
          message: "the team never drew inside its lead's workspace"
        }
      )
      .toBe(3)
    await expect(
      leadCard.locator('[data-team-sidebar-host]'),
      "the lead's members are not grouped by their hosts"
    ).toHaveCount(3)
    // Another project's lead reads as its own workspace's row, under its project and host; with every
    // lead drawn in its card, no block above names one apart.
    const hostLeadCard = view.locator('[data-worktree-card-lead]')
    await expect(
      hostLeadCard,
      "the paired host's new lead never drew in its own workspace"
    ).toHaveCount(1, { timeout: 60_000 })
    await expect(hostLeadCard).toContainText('Mochi')
    await expect(view.locator('[data-workspaces-leads]')).toHaveCount(0)
    // Why measured at 220 px once the age shows: the narrowest panel leaves a lead row short of room,
    // and there the lead's label read 'Lea…' while the name kept its own.
    await expect(hostLeadCard.locator('[data-team-sidebar-lead-age]')).not.toBeEmpty()
    await orcaPage.evaluate(() => window.__store!.getState().setSidebarWidth(220))
    await expect
      .poll(() =>
        orcaPage
          .locator('[data-worktree-sidebar-root]')
          .evaluate((panel) => panel.getBoundingClientRect().width)
      )
      .toBeLessThan(230)
    expect(
      await view
        .locator('[data-team-sidebar-lead-role]')
        .evaluateAll((labels) =>
          labels
            .filter((label) => label.scrollWidth > label.clientWidth)
            .map((label) => label.textContent)
        ),
      "a lead row cuts its lead's label at 220 px"
    ).toEqual([])
    await orcaPage.evaluate(() => window.__store!.getState().setSidebarWidth(280))
    await capturePanel(orcaPage, 'team', testInfo)
    await captureProjectsHeaderScenes(orcaPage, testInfo)
    await shot(orcaPage, 'team-window', testInfo)

    // (2b) All teams: both teams, the paired host's question answered here, a word to its lead.
    await expect(
      orcaPage.locator('[data-team-sidebar-rail] [data-team-rail="team"]'),
      'the rail still offers a Team tab beside the one list'
    ).toHaveCount(0)
    await expect(
      orcaPage.locator(
        '[data-team-sidebar-rail] [data-team-rail="workspaces"] [data-team-rail-badge]'
      ),
      "the list's badge leaves out the paired host's question"
    ).toHaveText(/[1-9]/)
    await view.locator('[data-team-sidebar-overview]').click()
    const teamsHome = orcaPage.locator('[data-teams-home]')
    await expect(teamsHome, 'All teams never opened in the right sidebar').toBeVisible()
    await expect(teamsHome.locator('[data-teams-home-team]')).toHaveCount(2)
    const cineco = teamsHome.locator('[data-teams-home-team]', { hasText: HOST.repoName })
    // Why: the host's repoName and this window's project name meet only by string.
    await expect(
      cineco.locator('[data-teams-home-team-asks="1"]'),
      'the cineco team is not marked as waiting on the person'
    ).toBeVisible()
    await expect(teamsHome.locator('[data-teams-home-team]').first()).toContainText(HOST.repoName)
    const asks = teamsHome.locator(`[data-teams-home-asks="${HOST.repoName}"]`)
    await expect(asks).toContainText(HOST_QUESTION.question)
    await expect(asks).toContainText('mac-mini')
    await captureRightPanel(orcaPage, 'all-teams', testInfo)
    await shot(orcaPage, 'all-teams-window', testInfo)
    await asks.getByRole('button', { name: 'Wait for QA' }).click()
    await expect
      .poll(() => fakePairedHostAnswers(electronApp), {
        message: "the answer never reached the question's own host"
      })
      .toEqual([
        expect.objectContaining({ worktreeId: HOST.worktreeId, id: HOST_QUESTION.id, option: 2 })
      ])
    await expect(asks, 'the answered question is still listed').toHaveCount(0)
    await cineco.locator('button[aria-expanded]').click()
    const thread = cineco.locator('[data-teams-home-thread]')
    // Why the element: the window runs in Spanish, so the field's English name is not on it.
    const composer = thread.locator('textarea')
    await composer.fill('Hold the deploy until QA signs off.')
    await composer.press('Enter')
    await expect(composer).toHaveValue('')
    await expect
      .poll(() => fakePairedHostPosts(electronApp), {
        message: "the message never reached the lead's host"
      })
      .toEqual([
        expect.objectContaining({
          worktreeId: HOST.worktreeId,
          text: 'Hold the deploy until QA signs off.'
        })
      ])
    await expect(thread.locator('[data-teams-home-post="owner"]')).toContainText('Hold the deploy')
    // The lead answers on its host; the open card shows it without being reopened.
    await setFakePairedLeadHost(electronApp, {
      posts: {
        [HOST.worktreeId]: [
          ...(await fakeHostThread(electronApp, HOST.worktreeId)),
          {
            id: 'lead-reply-1',
            at: new Date().toISOString(),
            author: { kind: 'lead' },
            ticket: null,
            kind: 'note',
            subject: 'Holding it. QA signs off tomorrow at 10.',
            body: '',
            waiting: false,
            replyTo: null,
            failure: null,
            prs: []
          }
        ]
      }
    })
    await expect(
      thread.locator('[data-teams-home-post="lead"]').last(),
      "the lead's reply never showed in All teams"
    ).toContainText('QA signs off tomorrow')
    await captureRightPanel(orcaPage, 'all-teams-thread', testInfo)
    await teamsHome.locator('[data-teams-home-close]').click()
    await expect(teamsHome).toHaveCount(0)
    // A new question on the paired host, for the screens below to show one from another project.
    await setFakePairedLeadHost(electronApp, {
      questions: [
        {
          repoId: HOST.repoId,
          repoName: HOST.repoName,
          worktreeId: HOST.worktreeId,
          questions: [
            {
              ...HOST_QUESTION,
              id: 'oq_mini_2',
              question: 'Rename the staging bucket to cineco-staging?',
              askedAt: minutesAgo(3)
            }
          ]
        }
      ]
    })

    // (3) What needs the person: the lead's Bandeja, with the other project's question below.
    await leadCard.locator('[data-sidebar-team-row="lead"]').click()
    await openTeamInbox(orcaPage, 'pending')
    await shot(orcaPage, 'needs-you', testInfo)

    // (4) The same list once the lead is chosen: every project and host's workspaces under the team.
    await expect(orcaPage.locator('[data-worktree-sidebar]')).toBeVisible()
    await capturePanel(orcaPage, 'workspaces', testInfo)

    // (5) The Agent Dashboard drawer.
    await orcaPage.evaluate(() => window.__store!.getState().setAgentDashboardDrawerOpen(true))
    await expect(orcaPage.locator('[data-agent-dashboard-sheet]')).toBeVisible()
    await shot(orcaPage, 'agent-dashboard', testInfo)
    await orcaPage.evaluate(() => window.__store!.getState().setAgentDashboardDrawerOpen(false))

    // (6) New workspace, then the tab bar's + menu.
    await orcaPage.evaluate(() =>
      window.__store!.getState().openModal('new-workspace-composer', { telemetrySource: 'sidebar' })
    )
    await expect(orcaPage.getByRole('dialog').first()).toBeVisible()
    await shot(orcaPage, 'new-workspace', testInfo)
    await orcaPage.evaluate(() => window.__store!.getState().closeModal())
    await expect(orcaPage.getByRole('dialog')).toHaveCount(0)
    await orcaPage.getByRole('button', { name: 'Nueva pestaña' }).first().click()
    await expect(orcaPage.getByRole('menu').first()).toBeVisible()
    await shot(orcaPage, 'new-tab-menu', testInfo)
    await closeMenu(orcaPage)

    // (7) Settings > Agents.
    await orcaPage.evaluate(() => {
      const state = window.__store!.getState()
      state.openSettingsTarget({ pane: 'agents', repoId: null })
      state.openSettingsPage()
    })
    await expect(orcaPage.locator('[data-settings-section="agents"]')).toBeVisible({
      timeout: 15_000
    })
    await shot(orcaPage, 'settings-agents', testInfo)
  })
})
