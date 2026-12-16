/**
 * ORCA-1757, owner-approved: Projects sorted by activity with filters, and agents working without a
 * lead shown live. 55 projects, a lead whose host counts its members (game.leadTeams), plain agents
 * in a project with no lead (one only by its worktree, as an SSH host's replayed agent arrives).
 * ORCA_E2E_CAPTURE=1 saves the panel at 220 and 280 px in light and dark.
 */
import type { ElectronApplication, Page, TestInfo } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { writeSettings } from './helpers/settings-write'
import { setTheme, THEMES } from './helpers/settings-window'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForPaneIdentitySnapshot } from './helpers/terminal'

const CAPTURE = process.env.ORCA_E2E_CAPTURE === '1'
const WIDTHS = [220, 280] as const
const DAY = 24 * 60 * 60 * 1000
const LEAF = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const LEAD_PANE = `seed-lead-tab:${LEAF(90)}`

// Why these: a realistic list; 'orca-oss' has the lead, 'tambora-web' a plain agent, the rest are quiet.
const NAMES = [
  'orca-oss',
  'tambora-web',
  'orca-sonar',
  'helpdesk_netsat',
  'cineco',
  'lune-core',
  'site',
  'mobile-app',
  'billing-api',
  'design-system',
  'docs',
  'infra',
  'analytics',
  'auth-service',
  'search',
  'notifications',
  'payments',
  'onboarding',
  'admin-panel',
  'cli',
  'sdk-js',
  'sdk-py',
  'data-pipeline',
  'ml-models',
  'marketing-site',
  'blog',
  'status-page',
  'chat-widget',
  'crm-sync',
  'reports',
  'exports',
  'imports',
  'webhooks',
  'scheduler',
  'mailer',
  'storage',
  'cdn-config',
  'feature-flags',
  'experiments',
  'i18n',
  'a11y-audit',
  'perf-lab',
  'security',
  'compliance',
  'legacy-portal',
  'partner-api',
  'kiosk',
  'pos-terminal',
  'warehouse',
  'fleet',
  'dispatch',
  'routing',
  'maps',
  'zeta'
]

type Seeded = { koombea: string; tamboraWorktree: string }

/** The local host's game.leads lists a lead for 'orca-oss', and game.leadTeams counts its members. */
async function seedLead(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ ipcMain }, leadPane) => {
    type Call = (event: unknown, args: { method: string; selector?: unknown }) => Promise<unknown>
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Call> })._invokeHandlers
    const real = handlers.get('runtime:call')!
    ipcMain.removeHandler('runtime:call')
    ipcMain.handle('runtime:call', async (event, args: { method: string }) => {
      const response = (await real(event, args)) as { result?: Record<string, unknown[]> }
      if (args.method === 'game.leads' && response?.result) {
        response.result.leads = [
          ...(response.result.leads ?? []),
          {
            handle: 'term_seed_lead',
            project: 'orca-oss',
            label: 'Run home',
            since: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
            paneKey: leadPane,
            worktreeId: 'wt-orca-oss'
          }
        ]
      }
      if (args.method === 'game.leadTeams' && response?.result) {
        response.result.teams = [
          ...(response.result.teams ?? []),
          { handle: 'term_seed_lead', paneKey: leadPane, members: 4, working: 3, waiting: 1 }
        ]
      }
      return response
    })
  }, LEAD_PANE)
}

/** 54 projects beside the real one, each a copy of the real repo and workspace under its own id. */
async function seedProjects(page: Page): Promise<Seeded> {
  return page.evaluate(
    ({ names, day }) => {
      const store = window.__store!
      const state = store.getState()
      const active = state.getKnownWorktreeById(state.activeWorktreeId!)!
      const repo = state.repos.find((one) => one.id === active.repoId)!
      const now = Date.now()
      const repos = [{ ...repo, displayName: 'koombea-ci' }]
      const worktreesByRepo: Record<string, unknown[]> = {
        [repo.id]: (state.worktreesByRepo[repo.id] ?? []).map((one) => ({
          ...one,
          lastActivityAt: now - 60_000
        }))
      }
      names.forEach((name, index) => {
        const id = `e2e-project-${name}`
        repos.push({ ...repo, id, displayName: name, path: `/tmp/e2e-projects/${name}` })
        // Why these ages: six in the last week (two of them active, so Recent holds four), the rest older.
        const age = index < 6 ? (index + 1) * day : (10 + index) * day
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
      return { koombea: active.id, tamboraWorktree: 'wt-tambora-web' }
    },
    { names: NAMES, day: DAY }
  )
}

async function seedAgent(
  page: Page,
  paneKey: string,
  state: 'working' | 'blocked',
  name: string,
  worktreeId?: string
): Promise<void> {
  await page.evaluate(
    ({ paneKey, state, name, worktreeId }) => {
      const now = Date.now()
      window
        .__store!.getState()
        .setAgentStatus(
          paneKey,
          { state, prompt: name, agentType: 'claude', lastAssistantMessage: name },
          name,
          { updatedAt: now, stateStartedAt: now - 4 * 60_000 },
          worktreeId ? { worktreeId } : undefined
        )
    },
    { paneKey, state, name, worktreeId }
  )
}

async function capture(page: Page, name: string, testInfo: TestInfo): Promise<void> {
  if (!CAPTURE) {
    return
  }
  await page.mouse.move(1200, 600)
  for (const width of WIDTHS) {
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

test('Projects group by activity with filters, and agents with no lead show live', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(CAPTURE ? 600_000 : 240_000)
  await waitForSessionReady(orcaPage)
  await waitForActiveWorktree(orcaPage)
  await ensureTerminalVisible(orcaPage)
  const pane = await waitForPaneIdentitySnapshot(orcaPage, 1)
  await writeSettings(orcaPage, { uiLanguage: 'en' })
  await orcaPage.setViewportSize({ width: 1440, height: 900 })
  await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarOpen(false))
  await seedLead(electronApp)
  const seeded = await seedProjects(orcaPage)
  // A plain Claude working in the open project's terminal, and one waiting known only by its worktree.
  await seedAgent(orcaPage, `${pane.tabId}:${pane.panes[0]!.leafId}`, 'working', 'Fix the CI cache')
  await seedAgent(orcaPage, `seed-tab-b:${LEAF(2)}`, 'blocked', 'Pick a runner', seeded.koombea)
  await seedAgent(
    orcaPage,
    `seed-tab-t:${LEAF(3)}`,
    'working',
    'Build the web',
    seeded.tamboraWorktree
  )

  const rail = orcaPage.locator('[data-team-sidebar-rail]')
  const team = orcaPage.locator('[data-team-sidebar]')
  await rail.locator('[data-team-rail="team"]').click()
  const projects = team.locator('[data-team-sidebar-section="projects"]')
  await expect(projects.locator('h3')).toHaveText('Projects55')

  // The lead's host counts 3 members working that no row here shows; the leads poll is 30 s.
  const workingNow = team.locator('[data-team-sidebar-working-now]')
  await expect(workingNow).toHaveAttribute('data-team-sidebar-working-now', '5', {
    timeout: 45_000
  })
  await expect(workingNow).toContainText('5 working')
  await expect(team.locator('[data-team-sidebar-no-lead-working]')).toHaveText(
    '1 agent working here'
  )

  const group = (name: string) => projects.locator(`[data-team-sidebar-project-group="${name}"]`)
  await expect(group('active')).toContainText('Active now3')
  await expect(group('recent')).toContainText('Recent4')
  await expect(group('others')).toContainText('Others48')
  await expect(group('others')).toHaveAttribute('aria-expanded', 'false')
  const row = (name: string) => projects.locator(`[data-team-sidebar-project-row="${name}"]`)
  await expect(row('orca-oss').locator('[data-team-sidebar-project-working]')).toHaveText('3')
  await expect(row('orca-oss').locator('[data-team-sidebar-project-needs-you]')).toHaveAttribute(
    'data-team-sidebar-project-needs-you',
    '1'
  )
  await expect(row('koombea-ci').locator('[data-team-sidebar-project-hosts]')).toContainText(
    '2 tabs'
  )
  await expect(row('orca-oss').locator('[data-team-sidebar-project-toggle]')).toHaveCount(0)
  await capture(orcaPage, 'projects', testInfo)

  // Working now opens to each busy tab, and the lead's team for the members only its host sees.
  await workingNow.locator('button').first().click()
  await expect(team.locator('[data-team-sidebar-working-team]')).toHaveText("3 in Run home's team")
  await expect(
    team.locator('[data-team-sidebar-working-now-list] [data-team-sidebar-agent-tab]')
  ).toHaveCount(2)
  // A project with no lead opens to its live agent tabs, the one known only by its worktree too.
  await row('koombea-ci').locator('[data-team-sidebar-project-toggle]').click()
  await expect(row('koombea-ci').locator('[data-team-sidebar-agent-tab]')).toHaveCount(2)
  await capture(orcaPage, 'working-open', testInfo)

  // A chip is a filter: one flat list, and the heading reads N of 55.
  await projects.locator('[data-team-sidebar-project-chip="active"]').click()
  await expect(projects.locator('h3')).toHaveText('Projects3 of 55')
  await expect(projects.locator('[data-team-sidebar-project-group]')).toHaveCount(0)
  await projects.locator('[data-team-sidebar-project-chip="lead"]').click()
  await expect(projects.locator('[data-team-sidebar-project-row]')).toHaveCount(1)
  await expect(row('orca-oss')).toBeVisible()
  await projects.locator('[data-team-sidebar-project-search]').fill('koom')
  await expect(projects.locator('h3')).toHaveText('Projects1 of 55')
  await capture(orcaPage, 'search', testInfo)
  await projects.locator('[data-team-sidebar-project-search]').fill('')
  await projects.locator('[data-team-sidebar-project-chip="all"]').click()

  // Pin from the row's hover action; the pin and the chip are saved in the UI state.
  await row('orca-sonar').hover()
  await row('orca-sonar').locator('[data-team-sidebar-project-pin]').click()
  await expect(group('pinned')).toContainText('Pinned1')
  await expect
    .poll(() => orcaPage.evaluate(async () => (await window.api.ui.get()).teamSidebarProjects))
    .toEqual({ chip: 'all', hostId: null, pinned: ['orca-sonar'], othersOpen: false })

  // The host filter lists every host that holds a project.
  await projects.locator('[data-team-sidebar-host-filter]').click()
  await expect(orcaPage.locator('[data-team-sidebar-host-option]')).toHaveCount(2)
  await orcaPage.keyboard.press('Escape')
})
