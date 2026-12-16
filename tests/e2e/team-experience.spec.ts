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
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { startLead } from './helpers/team-sidebar-lead'
import {
  CAPTURE,
  QUEUE,
  SMALL_TEAM,
  capturePanel,
  captureWindow,
  installTeamSidebarSeed,
  setTeamSidebarSeed
} from './helpers/team-sidebar-seed'
import { seedPairedHostSidebar } from './helpers/paired-host-sidebar-fixture'
import {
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

async function shot(page: Page, name: string, testInfo: TestInfo): Promise<void> {
  await page.mouse.move(1200, 880)
  await captureWindow(page, name, testInfo)
}

test.describe('ORCA-1783 team experience', () => {
  test.describe('first run', () => {
    test.use({ dismissOnboarding: false })

    test('the first run opens on its first question', async ({ orcaPage }, testInfo) => {
      test.setTimeout(240_000)
      await waitForSessionReady(orcaPage)
      await writeSettings(orcaPage, { uiLanguage: 'es' })
      await expectGuidedOnboarding(orcaPage)
      await orcaPage.setViewportSize({ width: 1440, height: 900 })
      await expect(orcaPage.locator('[data-onboarding-preview="project"] li').first()).toBeVisible({
        timeout: 30_000
      })
      await shot(orcaPage, 'first-run-1', testInfo)
      await orcaPage.locator('[data-onboarding-next]').click()
      await shot(orcaPage, 'first-run-2', testInfo)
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

    // (1) The open project's lead runs on the paired host; this window runs none.
    const view = await showTeamView(orcaPage)
    await expect(
      view.locator('[data-team-sidebar-project-lead]'),
      "the paired host's lead of this project never showed"
    ).toBeVisible({ timeout: 60_000 })
    await capturePanel(orcaPage, 'lead-elsewhere', testInfo)
    await view.locator('[data-team-sidebar-add]').click()
    await expect(orcaPage.getByRole('menu')).toBeVisible()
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
    await expect
      .poll(() => view.locator('[data-team-sidebar-agent]').count(), {
        timeout: 120_000,
        message: 'the team never drew'
      })
      .toBe(4)
    await expect(view.locator('[data-team-sidebar-lead]')).toHaveCount(2, { timeout: 60_000 })
    await capturePanel(orcaPage, 'team', testInfo)
    await shot(orcaPage, 'team-window', testInfo)

    // (3) What needs the person: the lead's Bandeja, with the other project's question below.
    await view.locator('[data-team-sidebar-agent]').first().click()
    await openTeamInbox(orcaPage, 'pending')
    await shot(orcaPage, 'needs-you', testInfo)

    // (4) The workspace list with every project and host.
    await orcaPage.locator('[data-team-sidebar-rail] [data-team-rail="workspaces"]').click()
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
