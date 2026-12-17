/**
 * ORCA-1757, owner-approved: projects filtered by activity, and agents working without a lead
 * counted live; since ORCA-1783 the chips, search and host filter narrow the one list itself. 55 projects, a lead whose host counts its members (game.leadTeams), plain agents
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

test('the one list narrows 55 projects by chip, search and host, and agents with no lead count as active', async ({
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
  await rail.locator('[data-team-rail="workspaces"]').click()
  const chip = (name: string) => team.locator(`[data-team-sidebar-project-chip="${name}"]`)
  const card = (worktreeId: string) => team.locator(`[data-worktree-id="${worktreeId}"]`)

  // The lead's project and the two whose agents work with no lead are active; the leads poll is 30 s.
  await expect(chip('active')).toHaveAttribute('title', 'Active: 3 projects', { timeout: 45_000 })
  await expect(chip('lead')).toHaveAttribute('title', 'With lead: 1 project')
  await expect(chip('all')).toHaveAttribute('title', 'All: 55 projects')
  await capture(orcaPage, 'projects', testInfo)

  // A chip narrows the one list itself: its workspaces, never a second list of projects.
  await chip('active').click()
  await expect(card(seeded.tamboraWorktree)).toBeVisible()
  await expect(card(seeded.koombea).first()).toBeVisible()
  await expect(card('wt-orca-sonar')).toHaveCount(0)
  await chip('lead').click()
  await expect(card('wt-orca-oss')).toBeVisible()
  await expect(card(seeded.tamboraWorktree)).toHaveCount(0)
  // The chip is saved in the UI state.
  await expect
    .poll(() => orcaPage.evaluate(async () => (await window.api.ui.get()).teamSidebarProjects))
    .toMatchObject({ chip: 'lead', hostId: null })
  await chip('all').click()

  // Search is an icon that opens its field; Esc clears it and folds it back.
  await team.locator('[data-sidebar-list-search-open]').click()
  const search = team.locator('[data-sidebar-list-search]')
  await search.fill('koom')
  await expect(card(seeded.koombea).first()).toBeVisible()
  await expect(card('wt-orca-oss')).toHaveCount(0)
  await capture(orcaPage, 'search', testInfo)
  await search.press('Escape')
  await expect(search).toHaveCount(0)
  await expect(team.locator('[data-sidebar-list-search-open]')).toBeVisible()

  // The host filter lists every host that holds a project.
  await team.locator('[data-team-sidebar-host-filter]').click()
  await expect(orcaPage.locator('[data-team-sidebar-host-option]')).toHaveCount(2)
  await orcaPage.keyboard.press('Escape')
})
