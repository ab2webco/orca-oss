/**
 * ORCA-1652: a whole first run on the rail layout, from an empty profile: onboarding, the first project
 * and workspace, a lead and a member, an owner question, the member's PR from green CI to merged, a
 * plugin page, Settings, a second project and a host that went offline. Every step lands on a new
 * view (rail, Team, Workspaces, right sidebar), never on the old nav, and no console error is printed.
 */
import { execFileSync } from 'node:child_process'
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { mkdirSync, realpathSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { ElectronApplication, Page } from '@stablyai/playwright-test'
import { expect, test } from './helpers/orca-app'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { createStdinLoggingAgent } from './helpers/game-member-stdin-agent'
import { seededReview } from './helpers/game-state-renderer-seed'
import { writeSettings } from './helpers/settings-write'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import {
  CAPTURE,
  SMALL_TEAM,
  captureWindow,
  capturePanel,
  installTeamSidebarSeed,
  setTeamSidebarSeed
} from './helpers/team-sidebar-seed'
import { railMoreEntry } from './helpers/team-rail-more'
import { createTerminalTabFromMenu } from './helpers/terminal-tab-menu'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { RuntimeTerminalListResult } from '../../src/shared/runtime-types'
import {
  addProjectFromOnboarding,
  chooseOnboardingAgent,
  expectGuidedOnboarding,
  finishOnboardingLater
} from './helpers/onboarding-guided'

test.use({ dismissOnboarding: false, seedTestRepo: false })

function createGitRepo(root: string, name: string): string {
  const repoPath = path.join(root, name)
  mkdirSync(repoPath)
  execFileSync('git', ['init', '-b', 'main'], { cwd: repoPath, stdio: 'pipe' })
  execFileSync('git', ['config', 'user.email', 'e2e@test.local'], { cwd: repoPath })
  execFileSync('git', ['config', 'user.name', 'E2E Test'], { cwd: repoPath })
  writeFileSync(path.join(repoPath, 'README.md'), `# ${name}\n`)
  execFileSync('git', ['add', 'README.md'], { cwd: repoPath })
  execFileSync('git', ['commit', '-m', 'Initial commit'], { cwd: repoPath })
  return repoPath
}

// Why the dialog stub: the native folder picker is the one step no E2E window can drive.
async function stubFolderPicker(app: ElectronApplication, folder: string): Promise<void> {
  await app.evaluate(({ dialog }, picked) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [picked], bookmarks: [] })
  }, folder)
}

async function createWorkspace(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'New workspace', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: /Create (Workspace|Worktree)/i })
  await expect(dialog).toBeVisible()
  await dialog.getByPlaceholder(/Type a name/i).fill(name)
  await dialog.getByRole('button', { name: /Create (Workspace|Worktree)/i }).click()
  await expect(dialog).toBeHidden({ timeout: 20_000 })
}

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

/** Installs the sample plugin with one page, enabled through the real consent dialog. */
async function installPluginPage(page: Page, root: string): Promise<void> {
  const pluginRoot = path.join(root, 'hello-orca')
  await cp(path.join(process.cwd(), 'examples', 'plugins', 'hello-orca'), pluginRoot, {
    recursive: true
  })
  const manifestPath = path.join(pluginRoot, 'orca-plugin.json')
  const manifest = JSON.parse(await readFile(manifestPath, 'utf8'))
  delete manifest.main
  manifest.contributes = {
    panels: [{ id: 'inbox', title: 'Inbox', icon: 'bell', entry: 'panel.html', surface: 'nav' }]
  }
  manifest.capabilities = [{ kind: 'storage' }]
  await writeFile(manifestPath, JSON.stringify(manifest, null, 2))
  await writeSettings(page, { pluginSystemEnabled: true })
  const pluginKey = await page.evaluate(async (source) => {
    const result = await window.api.plugins.install({ kind: 'local-path', path: source })
    if (!result.ok) {
      throw new Error(result.error)
    }
    await window.api.plugins.refresh()
    return result.pluginKey
  }, pluginRoot)
  await page.evaluate(() => {
    const state = window.__store!.getState()
    state.openSettingsTarget({ pane: 'plugins', repoId: null })
    state.openSettingsPage()
  })
  await page.getByRole('tab', { name: /^Installed/ }).click()
  const row = page.locator(`[data-plugin-key="${pluginKey}"]`)
  await row.getByRole('button', { name: 'Review & enable' }).click()
  const consent = page.getByRole('dialog', { name: 'Review permissions' })
  await consent.getByRole('button', { name: 'Enable plugin' }).click()
  await expect(consent).toBeHidden()
}

const MOD = process.platform === 'darwin' ? 'Meta' : 'Control'

test('a first run reaches every new view with no old screen, dead end or console error', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(CAPTURE ? 900_000 : 420_000)
  const consoleErrors: string[] = []
  orcaPage.on('console', (message) => {
    const { url } = message.location()
    // Why: Settings' Open In Apps favicons come from Google's favicon service, which some DNS blocks; that is the network, not the app (ORCA-1679).
    const remoteResource =
      message.text().startsWith('Failed to load resource') &&
      /^https:\/\/t\d\.gstatic\.com\/faviconV2/.test(url)
    if (message.type() === 'error' && !remoteResource) {
      consoleErrors.push(url ? `${message.text()} (${url})` : message.text())
    }
  })
  orcaPage.on('pageerror', (error) => consoleErrors.push(error.message))
  const agent = createStdinLoggingAgent()
  const root = realpathSync(await mkdtemp(path.join(os.tmpdir(), 'orca-e2e-first-run-')))
  const rail = orcaPage.locator('[data-team-sidebar-rail]')
  const body = orcaPage.locator('[data-team-sidebar]')
  const workspaces = orcaPage.locator('[data-worktree-sidebar]')
  const oldNav = orcaPage.locator('[data-contextual-tour-target="sidebar-navigation"]')
  try {
    // 1. First launch: an empty app opens on the guided first run, whose project row adds a project.
    await waitForSessionReady(orcaPage)
    await expectGuidedOnboarding(orcaPage)
    await captureWindow(orcaPage, 'flow-1-onboarding', testInfo)
    await chooseOnboardingAgent(orcaPage)
    await addProjectFromOnboarding(orcaPage)
    const addProject = orcaPage.getByRole('dialog', { name: /Add a project/i })
    await captureWindow(orcaPage, 'flow-1-add-project', testInfo)

    // 2. The first project lands on the rail's Workspaces view; the first workspace opens in it.
    await stubFolderPicker(electronApp, createGitRepo(root, 'demo-app'))
    await addProject
      .getByRole('button', { name: /Browse for a folder|Open a folder|Browse folder/i })
      .click()
    await waitForActiveWorktree(orcaPage)
    // This flow starts its lead by hand below, so it leaves the guided run for later.
    await finishOnboardingLater(orcaPage)
    await writeSettings(orcaPage, {
      uiLanguage: 'en',
      defaultTuiAgent: 'codex',
      agentCmdOverrides: { codex: agent.command },
      agentDefaultArgs: { codex: '' }
    })
    await expect(rail).toBeVisible()
    await expect(rail.locator('[data-team-rail="workspaces"]')).toHaveAttribute(
      'aria-current',
      'page'
    )
    await expect(workspaces).toContainText('demo-app')
    await expect(oldNav).toHaveCount(0)
    await capturePanel(orcaPage, 'flow-2-first-project', testInfo)
    await createWorkspace(orcaPage, 'first-task')
    await expect(
      orcaPage.locator('[role="option"][aria-current="page"]').filter({ hasText: 'first-task' })
    ).toBeVisible({ timeout: 30_000 })
    const leadWorktreeId = await waitForActiveWorktree(orcaPage)
    await captureWindow(orcaPage, 'flow-2-first-workspace', testInfo)

    // 3. A lead starts in that workspace: the sidebar turns to the Team view; a member joins it.
    // Why a new terminal tab: the workspace's own agent pane is attested, so only its process may act as it.
    await ensureTerminalVisible(orcaPage)
    await createTerminalTabFromMenu(orcaPage)
    await waitForActivePanePtyId(orcaPage)
    const pane = await waitForActivePaneHookDescriptor(orcaPage)
    await installTeamSidebarSeed(electronApp)
    const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'))
    const client = new RuntimeClient(userDataDir, 30_000, null, null)
    const lead = (
      await client.call<{ terminal: { handle: string } }>('terminal.resolvePane', {
        paneKey: pane.paneKey
      })
    ).result.terminal.handle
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
      worktreeId: leadWorktreeId,
      state: 'working',
      prompt: 'Lead the team'
    })
    await expect(rail.locator('[data-team-rail="team"]')).toHaveAttribute('aria-current', 'page', {
      timeout: 30_000
    })
    await expect(body).toBeVisible()
    const run = await client.call<{ run: { id: string } }>('orchestration.runCreate', {
      objective: 'First run',
      from: lead
    })
    const memberWorktreeId = await createBareWorktree(orcaPage, client, 'orca-1700')
    const task = await client.call<{ task: { id: string } }>('orchestration.taskCreate', {
      spec: 'Work on ORCA-1700',
      taskTitle: 'Clover · ORCA-1700',
      run: run.result.run.id,
      callerTerminalHandle: lead
    })
    const started = await client.call<{
      effects: { kind: string; role?: string; id?: string }[]
    }>('orchestration.workerStart', {
      task: task.result.task.id,
      from: lead,
      worktree: `id:${memberWorktreeId}`,
      displayName: 'Clover · ORCA-1700',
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
    const memberRow = body.locator(`[data-team-sidebar-agent="${memberPaneKey}"]`)
    await expect
      .poll(
        async () => {
          await emitCodexHookStatus(endpoint, {
            paneKey: memberPaneKey,
            worktreeId: memberWorktreeId,
            state: 'working',
            prompt: 'Work'
          })
          return memberRow.count()
        },
        { timeout: 120_000, message: 'the member never joined the Team view' }
      )
      .toBe(1)
    await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarOpen(false))
    await capturePanel(orcaPage, 'flow-3-lead-and-member', testInfo)

    // 4. An owner question shows on the rail and in Needs you, and leaves once answered there.
    await client.call('game.ownerAsk', {
      worktreeId: leadWorktreeId,
      terminalHandle: lead,
      ticket: 'ORCA-1700',
      question: 'Merge ORCA-1700 now?',
      options: ['Yes', 'Not yet']
    })
    const needsYou = body.locator('[data-team-sidebar-needs-you-line]')
    await expect(needsYou).toContainText('Merge ORCA-1700 now?', { timeout: 30_000 })
    await expect(rail.locator('[data-team-rail="team"] [data-team-rail-badge]')).toHaveText('1')
    await capturePanel(orcaPage, 'flow-4-owner-question', testInfo)
    // The answer shortcut opens Bandeja and only moves focus to the first answer; Enter sends it.
    await orcaPage.keyboard.press(`${MOD}+Shift+Y`)
    const pending = orcaPage.locator('[data-team-inbox-part="pending"]')
    await expect(pending.getByRole('button', { name: 'Yes', exact: true })).toBeFocused()
    await orcaPage.keyboard.press('Enter')
    await expect(pending.getByText('Merge ORCA-1700 now?')).toHaveCount(0, { timeout: 30_000 })
    await expect(needsYou).toHaveCount(0)
    await expect(rail.locator('[data-team-rail="team"] [data-team-rail-badge]')).toHaveCount(0)

    // 5. The member's PR, from green CI to merged; its row opens its card in the right sidebar.
    await setTeamSidebarSeed(electronApp, {
      agents: [],
      project: null,
      memberReviews: { 'ORCA-1700': seededReview(1701, 'open', 'success') }
    })
    const kind = memberRow.locator('[data-team-row-part="kind"]')
    await expect(kind).toHaveAttribute('data-kind', 'pr', { timeout: 60_000 })
    await expect(kind).toHaveAttribute('data-ci-tone', 'success')
    const prChip = memberRow.locator('[data-team-row-part="pr"]')
    await expect(prChip).toHaveAttribute('data-pr-glyph', 'passed')
    await expect(prChip).toHaveText('#1701')
    await memberRow.click()
    await expect
      .poll(() =>
        orcaPage.evaluate(() => {
          const s = window.__store!.getState()
          return `${s.activeWorktreeId}|${s.rightSidebarOpen}:${s.rightSidebarTab}`
        })
      )
      .toBe(`${memberWorktreeId}|true:agent`)
    // The right sidebar is the member's own Home, as upstream's bot view is.
    const card = orcaPage.locator('[data-agent-home][data-agent-home-role="member"]')
    await expect(card.locator('[data-agent-home-header]')).toContainText('ORCA-1700')
    await expect(card).toContainText('#1701')
    await captureWindow(orcaPage, 'flow-5-member-pr', testInfo)
    await setTeamSidebarSeed(electronApp, {
      agents: [],
      project: null,
      memberReviews: { 'ORCA-1700': seededReview(1701, 'merged', 'success') }
    })
    await expect(card).toContainText(/Merged ·/, { timeout: 60_000 })
    await expect(prChip).toHaveAttribute('data-pr-glyph', 'merged')
    await captureWindow(orcaPage, 'flow-5-member-merged', testInfo)
    await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarOpen(false))

    // The row's own actions, one click each: terminal, PR and stop, which asks before it acts.
    const actions = memberRow.locator('xpath=..').locator('[data-team-member-actions]')
    await memberRow.hover()
    await expect(actions).toBeVisible()
    await expect(actions.locator('[data-team-open-terminal]')).toBeVisible()
    await expect(actions.locator('[data-team-member-pr]')).toHaveAttribute('href', /\/pull\/1701$/)
    await actions.locator('[data-team-member-stop]').click()
    const stopConfirm = orcaPage.locator('[data-team-member-stop-confirm]')
    await expect(stopConfirm).toBeVisible()
    // At every panel width the confirm opens whole inside the panel and the actions leave the PR chip in view.
    const stopPopover = orcaPage.locator('[data-radix-popper-content-wrapper]', {
      has: stopConfirm
    })
    for (const width of [220, 280, 500]) {
      await orcaPage.evaluate((w) => window.__store!.getState().setSidebarWidth(w), width)
      await expect
        .poll(
          async () => {
            const panel = (await orcaPage.locator('[data-worktree-sidebar-root]').boundingBox())!
            const pop = (await stopPopover.boundingBox())!
            return pop.x >= panel.x && pop.x + pop.width <= panel.x + panel.width
          },
          { message: `stop confirm sits inside the ${width}px panel` }
        )
        .toBe(true)
      const pill = (await actions.boundingBox())!
      for (const part of ['pr', 'age', 'name']) {
        const box = (await memberRow.locator(`[data-team-row-part="${part}"]`).boundingBox())!
        const overlaps =
          box.x < pill.x + pill.width &&
          pill.x < box.x + box.width &&
          box.y < pill.y + pill.height &&
          pill.y < box.y + box.height
        expect(overlaps, `the actions leave the row's ${part} in view at ${width}px`).toBe(false)
      }
      await expect(memberRow.locator('[data-team-row-part="name"] b')).toHaveJSProperty(
        'textContent',
        'Clover'
      )
      const nameClipped = await memberRow
        .locator('[data-team-row-part="name"] b')
        .evaluate((el) => el.scrollWidth > el.clientWidth)
      expect(nameClipped, `the member's name reads whole at ${width}px`).toBe(false)
      const ticketShown = await memberRow.locator('[data-team-row-ticket]').evaluate((node) => {
        const el = node as HTMLElement
        const name = el.previousElementSibling as HTMLElement
        if (el.offsetTop !== name.offsetTop) {
          return 'hidden'
        }
        const probe = document.createElement('span')
        probe.style.font = getComputedStyle(el).font
        probe.textContent = 'ORCA-…'
        document.body.append(probe)
        const need = probe.getBoundingClientRect().width
        probe.remove()
        return el.clientWidth + 0.5 >= need ? 'readable' : 'fragment'
      })
      expect(ticketShown, `the ticket is whole enough or hidden at ${width}px`).not.toBe('fragment')
    }
    await orcaPage.evaluate(() => window.__store!.getState().setSidebarWidth(280))
    await capturePanel(orcaPage, 'flow-5-row-actions', testInfo)
    await orcaPage.getByRole('button', { name: 'Cancel', exact: true }).click()
    await expect(stopConfirm).toHaveCount(0)

    // "Go to the lead" names its keys in the lead row's tooltip, never drawn beside it (ORCA-1783).
    const leadKeys = body.locator('[data-team-sidebar-section="team"] [data-team-sidebar-shortcut]')
    await expect(leadKeys).toHaveCount(1)
    await leadKeys.hover()
    await expect(orcaPage.getByRole('tooltip').filter({ hasText: 'Go to the lead' })).toBeVisible()
    await orcaPage.mouse.move(1200, 600)

    // 6. A plugin page opens from the rail's More menu and closes back to the workspace.
    await installPluginPage(orcaPage, root)
    await orcaPage.evaluate(() => window.__store!.getState().closeSettingsPage())
    await (await railMoreEntry(orcaPage, 'Inbox')).click()
    await expect(orcaPage.locator('iframe[title="Inbox"]')).toBeVisible({ timeout: 15_000 })
    await expect(rail.locator('[data-team-rail="more"]')).toHaveAttribute('aria-current', 'page')
    await captureWindow(orcaPage, 'flow-6-plugin', testInfo)
    await orcaPage.getByRole('button', { name: 'Close Inbox' }).click()
    await expect(orcaPage.locator('iframe[title="Inbox"]')).toHaveCount(0)

    // 7. The gear at the rail's foot holds Help and Settings; Settings is a full page with no Team
    // sidebar toggle, and Back to app returns to the rail.
    await rail.locator('[data-team-rail="settings"]').click()
    const gear = orcaPage.getByRole('menu')
    await expect(gear.getByRole('menuitem', { name: 'Docs' })).toBeVisible()
    await gear.getByRole('menuitem', { name: /^Settings/ }).click()
    await expect
      .poll(() => orcaPage.evaluate(() => window.__store!.getState().activeView))
      .toBe('settings')
    await orcaPage.evaluate(() =>
      window.__store!.getState().openSettingsTarget({ pane: 'experimental', repoId: null })
    )
    await expect(orcaPage.getByText('Team sidebar', { exact: false })).toHaveCount(0)
    await captureWindow(orcaPage, 'flow-7-settings', testInfo)
    await orcaPage.getByRole('button', { name: 'Back to app' }).click()
    await expect
      .poll(() => orcaPage.evaluate(() => window.__store!.getState().activeView))
      .toBe('terminal')
    await expect(rail).toBeVisible()
    await rail.locator('[data-team-rail="team"]').click()
    await expect(body).toBeVisible()

    // 8. A second project opens when added; back on the lead's project, a member host that went
    // offline says so.
    const secondRepo = createGitRepo(root, 'second-app')
    await stubFolderPicker(electronApp, secondRepo)
    await rail.locator('[data-team-rail="workspaces"]').click()
    await orcaPage
      .getByRole('button', { name: /^Add (project|a project)$/i })
      .first()
      .click()
    await orcaPage
      .getByRole('menuitem', { name: /Browse for a folder|Open a folder|Browse folder/i })
      .or(
        orcaPage.getByRole('button', { name: /Browse for a folder|Open a folder|Browse folder/i })
      )
      .first()
      .click()
    await expect(workspaces).toContainText('second-app', { timeout: 30_000 })
    await rail.locator('[data-team-rail="team"]').click()
    // Why no Projects list: second-app opens on top, and demo-app's lead row in Leads opens it (ORCA-1783).
    await expect(body.locator('[data-team-sidebar-open-project]')).toHaveText('second-app')
    await expect(body.locator('[data-team-sidebar-project]')).toHaveCount(0)
    await expect
      .poll(() =>
        orcaPage.evaluate(() => {
          const s = window.__store!.getState()
          const repoId = s.getKnownWorktreeById(s.activeWorktreeId!)?.repoId
          return s.repos.find((repo) => repo.id === repoId)?.displayName
        })
      )
      .toBe('second-app')
    // The team follows the open project: second-app has no lead yet, so it says how to start one,
    // and the other project's lead stays one click away.
    // Why 'this project': the header names it once (ORCA-1783).
    await expect(body.locator('[data-team-sidebar-no-lead]')).toContainText(
      'No lead in this project'
    )
    await expect(body).not.toContainText('No lead in second-app')
    const leadRows = body.locator('[data-team-sidebar-section="leads"] [data-team-sidebar-lead]')
    await expect(leadRows).toHaveCount(1, { timeout: 45_000 })
    await expect(leadRows.first()).toContainText('demo-app')

    // A second lead starts in second-app: its team leads the view and Leads keeps the other one.
    await ensureTerminalVisible(orcaPage)
    await createTerminalTabFromMenu(orcaPage)
    await waitForActivePanePtyId(orcaPage)
    const secondPane = await waitForActivePaneHookDescriptor(orcaPage)
    const secondLead = (
      await client.call<{ terminal: { handle: string } }>('terminal.resolvePane', {
        paneKey: secondPane.paneKey
      })
    ).result.terminal.handle
    await client.call('terminal.send', {
      terminal: secondLead,
      text: 'node -e "setInterval(() => {}, 1e9)"',
      enter: true
    })
    await expect
      .poll(async () => {
        const registered = await client.call<{ registered: boolean }>('game.leadRegister', {
          terminalHandle: secondLead,
          project: 'second',
          label: 'Robin'
        })
        return registered.result.registered
      })
      .toBe(true)
    await expect(body.locator('[data-team-sidebar-section="team"]')).toBeVisible({
      timeout: 45_000
    })
    // Why one: the open project shows once, in the header and its team (ORCA-1783).
    await expect(leadRows).toHaveCount(1)
    await expect(leadRows.first()).toContainText('demo-app')
    await capturePanel(orcaPage, 'flow-8-two-leads', testInfo)

    // Workspaces lists the other project's lead above the workspaces; the open project's lead is its
    // worktree's own row there, never twice. The rail's shortcuts swap the views.
    await orcaPage.keyboard.press(`${MOD}+Shift+K`)
    await expect(rail.locator('[data-team-rail="workspaces"]')).toHaveAttribute(
      'aria-current',
      'page'
    )
    const workspacesLeads = orcaPage.locator('[data-workspaces-leads] [data-team-sidebar-lead]')
    await expect(workspacesLeads).toHaveCount(1)
    await expect(workspacesLeads).toContainText('demo-app')
    await capturePanel(orcaPage, 'flow-8-workspaces-leads', testInfo)
    await orcaPage.keyboard.press(`${MOD}+Shift+H`)
    await expect(rail.locator('[data-team-rail="team"]')).toHaveAttribute('aria-current', 'page')

    // Back on the first project from its lead row; a member host that went offline says so.
    await leadRows.filter({ hasText: 'demo-app' }).click()
    await expect
      .poll(() =>
        orcaPage.evaluate(() => {
          const s = window.__store!.getState()
          const repoId = s.getKnownWorktreeById(s.activeWorktreeId!)?.repoId
          return s.repos.find((repo) => repo.id === repoId)?.displayName
        })
      )
      .toBe('demo-app')
    await setTeamSidebarSeed(electronApp, { agents: SMALL_TEAM, project: null })
    await expect(body.locator('[data-team-sidebar-host]').last()).toContainText('Offline', {
      timeout: 60_000
    })
    await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarOpen(false))
    await capturePanel(orcaPage, 'flow-8-projects-and-hosts', testInfo)

    // The next-member shortcut selects the member waiting on a permission prompt.
    await orcaPage.keyboard.press(`${MOD}+Shift+X`)
    await expect(body.locator('[data-team-sidebar-agent][data-current="true"]')).toContainText(
      'Nibbles'
    )

    await expect(oldNav).toHaveCount(0)
    expect(consoleErrors, 'the first run printed console errors').toEqual([])
  } finally {
    agent.dispose()
    await rm(root, { recursive: true, force: true })
  }
})
