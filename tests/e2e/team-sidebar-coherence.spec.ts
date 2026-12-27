/**
 * ORCA-1652 coherence: each piece of team data has one home. The owner question never shows in
 * full in two visible places, the lead reads one status everywhere, the scene and the merge queue
 * live once on the lead's Home, the old Team tab is gone, every view has a way out, the rail foot
 * is one gear menu, and the + menu reads whole.
 */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { ElectronApplication, Locator, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { writeSettings } from './helpers/settings-write'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { QUESTION, startLead } from './helpers/team-sidebar-lead'
import {
  QUEUE,
  SMALL_TEAM,
  installTeamSidebarSeed,
  setTeamSidebarSeed
} from './helpers/team-sidebar-seed'
import { ORCA_REPOSITORY_URL } from '../../src/shared/orca-repository-url'
import { ORCA_CHANGELOG_URL, ORCA_DOCS_INDEX_URL } from '../../src/shared/orca-docs-urls'

type OpenedUrlsGlobal = { __orcaOpenedUrls?: string[] }

const right = (page: Page): Locator => page.locator('[data-right-sidebar-root]')
const left = (page: Page): Locator => page.locator('[data-team-sidebar]')
const home = (page: Page): Locator => right(page).locator('[data-agent-home]')
const leftAgent = (page: Page, key: string): Locator =>
  left(page).locator(`[data-team-sidebar-agent="${key}"]`)

/** The scene's drawn strip: the floors' view or the 3D stage, without the floor buttons or the grip. */
async function sceneStripHeight(page: Page): Promise<number> {
  const stage = home(page)
    .locator('[data-team-floors-scroll], [data-team-scene-office3d], [data-team-scene-diorama]')
    .first()
  return stage.evaluate((node) => Math.round(node.getBoundingClientRect().height))
}

/** A Team now card opens its member's Home from its icon; a click on the row only expands it. */
async function openFromTeamNow(page: Page, key: string): Promise<void> {
  const row = home(page).locator(`[data-agent-home-member="${key}"]`)
  if ((await row.getAttribute('data-expanded')) !== 'true') {
    await row.locator('[data-agent-home-row-toggle]').click()
  }
  await row.locator('[data-agent-home-open-home]').click()
}

async function visibleCount(locator: Locator): Promise<number> {
  return locator.evaluateAll(
    (nodes) => nodes.filter((node) => (node as HTMLElement).checkVisibility()).length
  )
}

async function openTeam(app: ElectronApplication, page: Page): Promise<string> {
  await waitForSessionReady(page)
  await installTeamSidebarSeed(app)
  await writeSettings(page, {
    uiLanguage: 'en',
    orchestratorGame: { panel: { look: 'game', style: 'pixel' } }
  })
  await startLead(app, page)
  await setTeamSidebarSeed(app, { agents: SMALL_TEAM, project: QUEUE })
  await page.locator('[data-team-sidebar-rail] [data-team-rail="team"]').click()
  const agents = left(page).locator('[data-team-sidebar-agent]')
  await expect.poll(() => agents.count(), { timeout: 120_000 }).toBe(4)
  const lead = await agents
    .first()
    .evaluate((node) => (node as HTMLElement).dataset.teamSidebarAgent ?? '')
  await agents.first().click()
  await expect(home(page)).toHaveAttribute('data-agent-home-role', 'lead')
  return lead
}

test.describe('Team data has one home (ORCA-1652)', () => {
  test.setTimeout(480_000)

  test('the owner question shows in full in one visible place, open or closed', async ({
    electronApp,
    orcaPage
  }) => {
    await openTeam(electronApp, orcaPage)
    const question = orcaPage.getByText(QUESTION, { exact: false })
    const inbox = right(orcaPage).locator('[data-team-inbox]')
    // Lead Home open: the full card lives only in Bandeja; the left says it in one line, once.
    const cards = orcaPage.locator('[data-game-owner-question]')
    const line = left(orcaPage).locator('[data-team-sidebar-needs-you-line]')
    await expect(home(orcaPage).locator('[data-agent-home-needs-you-line]')).toBeVisible()
    await expect(home(orcaPage).getByText(QUESTION)).toHaveCount(0)
    await expect(line).toContainText(QUESTION)
    await expect(cards).toHaveCount(0)
    await expect.poll(() => visibleCount(question), { message: 'the question shows twice' }).toBe(1)
    // The left line opens Bandeja on Pending, the one full card; with Bandeja open the line goes.
    await line.click()
    await expect(inbox.locator('[data-team-inbox-part="pending"]')).toBeVisible()
    await expect(inbox.getByText(QUESTION).first()).toBeVisible()
    await expect(line).toHaveCount(0)
    await expect.poll(() => visibleCount(question), { message: 'the question shows twice' }).toBe(1)

    // Right sidebar closed: the left line is back, and no card is shown anywhere.
    await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarOpen(false))
    await expect(line).toContainText(QUESTION)
    await expect(cards).toHaveCount(0)
    await expect.poll(() => visibleCount(question)).toBe(1)
  })

  test('an agent reads one status on the left and on Home, in words, never a shell command', async ({
    electronApp,
    orcaPage
  }) => {
    const lead = await openTeam(electronApp, orcaPage)
    // Biscuit runs a shell command, as the owner's lead did when its row printed the command.
    const command = 'C="$ORCA_GAME_CLI"; "$C" worktree rm --worktree branch:x'
    await setTeamSidebarSeed(electronApp, {
      agents: [{ ...SMALL_TEAM[0], toolName: 'Bash', toolInput: command }, ...SMALL_TEAM.slice(1)],
      project: QUEUE
    })
    const shell = /\$ORCA_GAME_CLI|worktree rm|Bash ·/
    const biscuitLeft = leftAgent(orcaPage, 'seed:1142')
    await expect(biscuitLeft).toContainText('Running a command')
    // Team now reads the plain status; what it is doing shows once its card is opened.
    const biscuitHome = home(orcaPage).locator('[data-agent-home-member="seed:1142"]')
    await expect(biscuitHome).toContainText('Working')
    await biscuitHome.locator('[data-agent-home-row-toggle]').click()
    await expect(biscuitHome.locator('[data-agent-home-row-detail]')).toContainText(
      'Running a command'
    )
    await expect(left(orcaPage)).not.toContainText(shell)
    await expect(home(orcaPage)).not.toContainText(shell)

    // The lead, working with an open question, reads one plain state on the left and on its Home;
    // the question itself lives in Needs you and the rail badge (ORCA-1783).
    const header = home(orcaPage).locator('[data-agent-home-header]')
    const leadLeft = leftAgent(orcaPage, lead)
    await expect(header).toContainText('Working')
    await expect(leadLeft.locator('[data-team-row-part="act"]')).toHaveText('Working')
    await expect(header).not.toContainText('Waiting for you')
    await expect(leadLeft).not.toContainText('Waiting for you')
    await expect(left(orcaPage).locator('[data-team-sidebar-needs-you-line]')).toHaveCount(1)
    await expect(home(orcaPage)).not.toContainText(/\bWorking\b.*Alfred|Status\s*Working/)

    await biscuitLeft.click()
    await expect(home(orcaPage)).toHaveAttribute('data-agent-home-role', 'member')
    await expect(header).toContainText('Running a command')
    await expect(home(orcaPage)).not.toContainText(shell)
  })

  test('the scene band and the merge queue live once, on the lead Home', async ({
    electronApp,
    orcaPage
  }) => {
    await openTeam(electronApp, orcaPage)
    const band = home(orcaPage).locator('[data-team-scene]')
    await expect(band).toHaveCount(1)
    expect(
      await sceneStripHeight(orcaPage),
      'the band on Home is a compact strip'
    ).toBeLessThanOrEqual(140)
    // Sized by dragging its bottom edge, not by a toggle (owner, 2026-12-10).
    await expect(home(orcaPage).locator('[data-agent-home-scene-toggle]')).toHaveCount(0)
    await expect(home(orcaPage).locator('[data-team-building-resize]')).toBeVisible()
    // A strip shorter than one floor shows no elevator: cropped, it read as a black bar (ORCA-1652).
    const shaft = home(orcaPage).locator('[data-team-elevator-shaft]')
    await expect(shaft).toHaveCount(0)
    await home(orcaPage).locator('[data-team-building-resize]').press('End')
    await expect(shaft).toBeVisible()
    await home(orcaPage).locator('[data-team-building-resize]').press('Home')
    await expect(shaft).toHaveCount(0)

    // The Home keeps one queue line; the queue's PRs live in the PRs tab (ORCA-1652).
    await expect(home(orcaPage).locator('[data-agent-home-queue-line]')).toContainText('2')
    await expect(home(orcaPage).getByText('Launch E2E waits')).toHaveCount(0)
    await expect(left(orcaPage).locator('[data-team-sidebar-section="queue"]')).toHaveCount(0)
    await expect(left(orcaPage).locator('[data-team-sidebar-queue-link]')).toBeVisible()

    await leftAgent(orcaPage, 'seed:1142').click()
    await expect(home(orcaPage)).toHaveAttribute('data-agent-home-role', 'member')
    await expect(home(orcaPage).locator('[data-team-scene]')).toHaveCount(0)
    // The left's queue line opens the PRs tab, where the queue's order is.
    await left(orcaPage).locator('[data-team-sidebar-queue-link]').click()
    await expect(right(orcaPage).locator('[data-team-prs]')).toBeVisible()
    await expect.poll(() => visibleCount(orcaPage.getByText('Launch E2E waits'))).toBe(1)
  })

  test('the lead Home adds what the left cannot show and keeps its actions in the header menu', async ({
    electronApp,
    orcaPage
  }) => {
    await openTeam(electronApp, orcaPage)
    const header = home(orcaPage).locator('[data-agent-home-header]')
    // The orca.yaml and Orca actions sit one click away in the header, not as a row over the Home.
    await expect(
      header.locator('[data-agent-home-menu-slot] [aria-label="All actions"]')
    ).toBeVisible()
    await expect(home(orcaPage).locator('[data-team-action]')).toHaveCount(0)
    await header.locator('[aria-label="All actions"]').click()
    await expect(orcaPage.getByRole('menu', { name: 'All actions' })).toBeVisible()
    // Automations is a rail page; the menu does not repeat it.
    await expect(orcaPage.locator('[data-agent-home-automations]')).toHaveCount(0)
    await orcaPage.keyboard.press('Escape')
    // Now says what each member does; the host-grouped rows and the project row stay on the left.
    const nowSection = home(orcaPage).locator('[data-agent-home-section="now"]')
    await expect(nowSection.locator('[data-agent-home-member]')).toHaveCount(3)
    for (const gone of ['members', 'project', 'automations']) {
      await expect(home(orcaPage).locator(`[data-agent-home-section="${gone}"]`)).toHaveCount(0)
    }
    // Model and branch read as one muted line in the UI font, never the mono crumb.
    await expect(header.locator('[data-agent-home-meta]')).not.toHaveCSS('font-family', /mono/i)
  })

  // Owner, 2026-12-10: a row click selects or expands, never opens a terminal; only the icon does.
  test('a Team now row shows its machine and expands in place on click, never opening a terminal', async ({
    electronApp,
    orcaPage
  }) => {
    await openTeam(electronApp, orcaPage)
    const nowSection = home(orcaPage).locator('[data-agent-home-section="now"]')
    const row = nowSection.locator('[data-agent-home-member]').filter({ hasText: 'Nibbles' })
    await expect(row.locator('[data-agent-home-machine]')).toHaveText('imac')
    await expect(row).toHaveAttribute('data-expanded', 'false')
    const where = () =>
      orcaPage.evaluate(() => {
        const state = window.__store!.getState()
        return { tab: state.activeTabId, worktree: state.activeWorktreeId, view: state.activeView }
      })
    const before = await where()
    await row.locator('[data-agent-home-row-toggle]').click()
    await expect(row).toHaveAttribute('data-expanded', 'true')
    const detail = row.locator('[data-agent-home-row-detail]')
    await expect(detail).toContainText('imac')
    await expect(detail.locator('[data-team-open-terminal]')).toHaveCount(1)
    await expect(detail.locator('[data-agent-home-open-home]')).toHaveCount(1)
    // The click changed nothing else: same tab, same workspace, still the lead's Home.
    expect(await where()).toEqual(before)
    await expect(home(orcaPage)).toHaveAttribute('data-agent-home-role', 'lead')
    await row.locator('[data-agent-home-row-toggle]').click()
    await expect(row).toHaveAttribute('data-expanded', 'false')
    // Its Home opens from the icon, not the row.
    await row.locator('[data-agent-home-row-toggle]').click()
    await detail.locator('[data-agent-home-open-home]').click()
    await expect(home(orcaPage)).toHaveAttribute('data-agent-home-role', 'member')
  })

  test('the lead Home scene grows by dragging its bottom edge and keeps that height after a reload', async ({
    electronApp,
    orcaPage
  }) => {
    await openTeam(electronApp, orcaPage)
    const heightOf = () => sceneStripHeight(orcaPage)
    const opened = await heightOf()
    expect(opened, 'the scene opens as a short strip').toBeLessThanOrEqual(140)
    const grip = home(orcaPage).locator('[data-team-building-resize]')
    const box = await grip.boundingBox()
    expect(box, 'the grip under the scene').not.toBeNull()
    const x = box!.x + box!.width / 2
    const y = box!.y + box!.height / 2
    await orcaPage.mouse.move(x, y)
    await orcaPage.mouse.down()
    await orcaPage.mouse.move(x, y + 40, { steps: 4 })
    await orcaPage.mouse.move(x, y + 80, { steps: 4 })
    await orcaPage.mouse.up()
    await expect.poll(heightOf).toBeGreaterThan(opened + 40)
    const dragged = await heightOf()

    await orcaPage.reload()
    await waitForSessionReady(orcaPage)
    await orcaPage.locator('[data-team-sidebar-rail] [data-team-rail="team"]').click()
    await left(orcaPage).locator('[data-team-sidebar-agent]').first().click()
    await expect(home(orcaPage)).toHaveAttribute('data-agent-home-role', 'lead')
    await expect.poll(heightOf, { timeout: 30_000 }).toBe(dragged)
  })

  test('the old Team tab and Machines are gone, and Bandeja and PRs are agent tabs', async ({
    electronApp,
    orcaPage
  }) => {
    await openTeam(electronApp, orcaPage)
    const strip = right(orcaPage).locator('[data-right-sidebar-tab]')
    const ids = await strip.evaluateAll((tabs) =>
      tabs.map((tab) => (tab as HTMLElement).dataset.rightSidebarTab ?? '')
    )
    // Bandeja and PRs follow Home, each the one home of its kind; Connectors stays hidden until a
    // member's servers can be switched (ORCA-1669 part 2); Machines is a rail page.
    expect(ids.slice(0, 5)).toEqual(['agent', 'agent-inbox', 'agent-prs', 'vault', 'explorer'])
    expect(ids).not.toContain('agent-connectors')
    expect(ids).not.toContain('team')
    await expect(right(orcaPage).getByRole('tab', { name: 'Machines', exact: true })).toHaveCount(0)
    // A saved 'team' tab from an older build lands on the lead Home.
    await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarTab('team'))
    await expect(home(orcaPage)).toHaveAttribute('data-agent-home-role', 'lead')
    expect(await orcaPage.locator('[data-team-panel]').count()).toBe(0)
  })

  test('every agent view has a way out: breadcrumb, Back and Esc keep the left in step', async ({
    electronApp,
    orcaPage
  }) => {
    const lead = await openTeam(electronApp, orcaPage)
    const leadName = (await home(orcaPage).locator('[data-agent-home-title]').textContent())!.trim()
    const crumbs = home(orcaPage).locator('[data-agent-home-breadcrumb]')
    await expect(crumbs).toHaveCount(0)

    // Lead Home → a member from its members list.
    await openFromTeamNow(orcaPage, 'seed:1142')
    await expect(home(orcaPage)).toHaveAttribute('data-agent-home-role', 'member')
    await expect(crumbs).toContainText(leadName)
    await expect(crumbs.locator('[aria-current="page"]')).toHaveText('Biscuit')
    await expect(leftAgent(orcaPage, 'seed:1142')).toHaveAttribute('data-current', 'true')

    // Breadcrumb back to the lead.
    await crumbs.getByRole('button', { name: leadName, exact: true }).click()
    await expect(home(orcaPage)).toHaveAttribute('data-agent-home-role', 'lead')
    await expect(leftAgent(orcaPage, lead)).toHaveAttribute('data-current', 'true')

    // Esc inside the right sidebar goes back one level.
    await openFromTeamNow(orcaPage, 'seed:1142')
    await expect(home(orcaPage)).toHaveAttribute('data-agent-home-role', 'member')
    await home(orcaPage).locator('[data-agent-home-header]').click()
    await orcaPage.keyboard.press('Escape')
    await expect(home(orcaPage)).toHaveAttribute('data-agent-home-role', 'lead')
    await expect(leftAgent(orcaPage, lead)).toHaveAttribute('data-current', 'true')

    // The Back button does the same.
    await leftAgent(orcaPage, 'seed:1142').click()
    await home(orcaPage).locator('[data-agent-home-back]').click()
    await expect(home(orcaPage)).toHaveAttribute('data-agent-home-role', 'lead')
  })

  test('the rail foot is one gear menu whose entries each open their target', async ({
    electronApp,
    orcaPage
  }) => {
    await waitForSessionReady(orcaPage)
    await writeSettings(orcaPage, { uiLanguage: 'en' })
    await electronApp.evaluate(({ ipcMain }) => {
      const opened: string[] = []
      ;(globalThis as OpenedUrlsGlobal).__orcaOpenedUrls = opened
      ipcMain.removeHandler('shell:openUrl')
      ipcMain.handle('shell:openUrl', (_event, url: string) => {
        opened.push(url)
      })
    })
    const rail = orcaPage.locator('[data-team-sidebar-rail]')
    await expect(rail.locator('[data-team-rail="help"]')).toHaveCount(0)
    const gear = rail.locator('[data-team-rail="settings"]')
    const menu = orcaPage.getByRole('menu')
    // Why wait for no menu first: a click during the last menu's exit animation lands on it.
    const pick = async (name: string): Promise<void> => {
      await expect(menu).toHaveCount(0)
      await gear.click()
      const item = menu.getByRole('menuitem', { name, exact: false }).first()
      await expect(item).toBeVisible()
      await item.click()
    }

    await gear.click()
    for (const name of [
      'Settings',
      'Keyboard Shortcuts',
      'Send Feedback',
      'Onboarding',
      'Docs',
      'Changelog',
      'GitHub',
      'Check for Updates',
      'Restart Orca Lab'
    ]) {
      await expect(menu.getByRole('menuitem', { name, exact: false }).first()).toBeVisible()
    }
    await expect(menu.locator('[data-gear-account]')).toBeVisible()
    await expect(menu.getByRole('menuitem', { name: /Discord|^X$/ })).toHaveCount(0)
    await orcaPage.keyboard.press('Escape')

    const activeView = (): Promise<string> =>
      orcaPage.evaluate(() => window.__store!.getState().activeView)
    const leaveSettings = (): Promise<void> =>
      orcaPage.evaluate(() => window.__store!.getState().closeSettingsPage())
    await pick('Settings')
    await expect.poll(activeView).toBe('settings')
    await leaveSettings()
    await pick('Keyboard Shortcuts')
    await expect(orcaPage.locator('[data-settings-section="shortcuts"]')).toBeInViewport()
    await leaveSettings()
    await pick('Send Feedback')
    await expect(orcaPage.getByRole('dialog')).toBeVisible()
    await orcaPage.keyboard.press('Escape')
    await expect(orcaPage.getByRole('dialog')).toHaveCount(0)
    await pick('Orca account')
    await expect.poll(activeView).toBe('settings')
    await expect(orcaPage.locator('[data-settings-section="orca-account"]')).toBeInViewport()
    await leaveSettings()
    for (const name of ['Docs', 'Changelog', 'GitHub']) {
      await pick(name)
    }
    await expect
      .poll(() =>
        electronApp.evaluate(() => (globalThis as OpenedUrlsGlobal).__orcaOpenedUrls ?? [])
      )
      .toEqual([ORCA_DOCS_INDEX_URL, ORCA_CHANGELOG_URL, ORCA_REPOSITORY_URL])
    await pick('Onboarding')
    await expect(orcaPage.locator('[data-onboarding-modal]')).toBeVisible()
  })

  test('the + menu labels read whole (no account lines since ORCA-1701)', async ({
    electronApp,
    orcaPage
  }) => {
    // The owner's case: a kept lead in Spanish, whose account beside the label cut "Reabrir el …".
    await waitForSessionReady(orcaPage)
    const worktreeId = await waitForActiveWorktree(orcaPage)
    await writeSettings(orcaPage, { uiLanguage: 'es' })
    const place = await orcaPage.evaluate((id) => {
      const state = window.__store!.getState()
      const repoId = state.getKnownWorktreeById(id)?.repoId
      const repo = state.repos.find((candidate) => candidate.id === repoId)
      return repo ? { connectionId: repo.connectionId ?? null, path: repo.path } : null
    }, worktreeId)
    expect(place).not.toBeNull()
    const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'))
    const leadsDir = join(userDataDir, 'orchestrator-game-leads')
    mkdirSync(leadsDir, { recursive: true })
    const placeName = createHash('sha256')
      .update(`place:${place!.connectionId ?? 'local'}:${place!.path.replace(/[\\/]+$/, '')}`)
      .digest('hex')
      .slice(0, 32)
    writeFileSync(
      join(leadsDir, `${placeName}.lead.json`),
      JSON.stringify({ sessionId: 'e2e-kept', agentArgs: null, worktreeId, accountId: null })
    )
    await orcaPage.getByRole('button', { name: 'Nueva pestaña' }).first().click()
    const menu = orcaPage.getByRole('menu').first()
    const reopen = menu.getByRole('menuitem', { name: /Reabrir el equipo/ })
    await expect(reopen).toBeVisible({ timeout: 30_000 })
    const cut = await menu.locator('[role="menuitem"] span').evaluateAll((nodes) =>
      nodes
        // Why skip sr-only: the icon row's labels are hidden by design and read by its tooltip.
        .filter(
          (node) => !node.classList.contains('sr-only') && node.scrollWidth > node.clientWidth + 1
        )
        .map((node) => node.textContent ?? '')
    )
    expect(cut, 'menu labels cut').toEqual([])
  })
})
