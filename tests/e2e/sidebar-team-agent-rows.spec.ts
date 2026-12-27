import type { ElectronApplication, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { createStdinLoggingAgent } from './helpers/game-member-stdin-agent'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { RuntimeTerminalListResult } from '../../src/shared/runtime-types'
import { worktreeRow } from './worktree-row-locators'

const WIDTHS = [1440, 768, 390, 320]
type Call = (
  event: unknown,
  args: { method: string }
) => Promise<{ result?: Record<string, unknown> }>

async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await writeSettings(page, { theme })
  await expect
    .poll(async () =>
      page.evaluate(() => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'))
    )
    .toBe(theme)
}

// Why: E2E has no PR provider, so ORCA-1142's PR is added to the real game.state on its way in.
async function addPr(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Call> })._invokeHandlers
    const real = handlers.get('runtime:call')!
    ipcMain.removeHandler('runtime:call')
    ipcMain.handle('runtime:call', async (event, args: { method: string }) => {
      const response = await real(event, args)
      if (args.method !== 'game.state' || !Array.isArray(response.result?.agents)) {
        return response
      }
      const agents = (response.result.agents as { displayName?: string }[]).map((one) =>
        one.displayName?.includes('ORCA-1142')
          ? {
              ...one,
              review: {
                provider: 'github',
                number: 923,
                title: 'Logins',
                url: 'https://github.com/o/r/pull/923',
                state: 'open',
                ci: 'success'
              }
            }
          : one
      )
      return { ...response, result: { ...response.result, agents } }
    })
  })
}

async function createBareWorktree(page: Page, client: RuntimeClient, name: string) {
  const id = await page.evaluate(async (branch) => {
    const state = window.__store!.getState()
    const active = Object.values(state.worktreesByRepo)
      .flat()
      .find((worktree) => worktree.id === state.activeWorktreeId)!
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

// ORCA-1148 S1 and S2: with the Team panel closed, the lead's and members' cards read as V30's rows.
test('the sidebar draws the lead and its members as V30 agent rows', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(420_000)
  const agent = createStdinLoggingAgent()
  try {
    await waitForSessionReady(orcaPage)
    const leadWorktreeId = await waitForActiveWorktree(orcaPage)
    await ensureTerminalVisible(orcaPage)
    await waitForActivePanePtyId(orcaPage)
    const pane = await waitForActivePaneHookDescriptor(orcaPage)
    const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'))
    const client = new RuntimeClient(userDataDir, 30_000, null, null)
    const lead = (
      await client.call<{ terminal: { handle: string } }>('terminal.resolvePane', {
        paneKey: pane.paneKey
      })
    ).result.terminal.handle
    const repoId = await orcaPage.evaluate(() => {
      const state = window.__store!.getState()
      return state.getKnownWorktreeById(state.activeWorktreeId!)!.repoId
    })
    await writeSettings(orcaPage, {
      uiLanguage: 'es',
      defaultTuiAgent: 'codex',
      agentCmdOverrides: { codex: agent.command },
      agentDefaultArgs: { codex: '' },
      orchestratorGameProjects: { [repoId]: { orchestrator: { label: 'Castillo' } } }
    })
    await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarOpen(false))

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
          label: 'Castillo'
        })
        return registered.result.registered
      })
      .toBe(true)
    // Why: the rows drop what an open Team tab already says, so shut the one the lead start opens.
    await expect
      .poll(() => orcaPage.evaluate(() => window.__store!.getState().rightSidebarOpen), {
        message: 'the lead start never opened the Team panel'
      })
      .toBe(true)
    await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarOpen(false))
    const endpoint = await readHookEndpoint(electronApp)
    await emitCodexHookStatus(endpoint, {
      paneKey: pane.paneKey,
      worktreeId: leadWorktreeId,
      state: 'working',
      prompt: 'Lead the team'
    })

    const run = await client.call<{ run: { id: string } }>('orchestration.runCreate', {
      objective: 'Sidebar rows',
      from: lead
    })
    const member = async (ticket: string, displayName: string) => {
      const worktreeId = await createBareWorktree(orcaPage, client, ticket.toLowerCase())
      const task = await client.call<{ task: { id: string } }>('orchestration.taskCreate', {
        spec: `Work on ${ticket}`,
        taskTitle: displayName,
        run: run.result.run.id,
        callerTerminalHandle: lead
      })
      const started = await client.call<{
        effects: { kind: string; role?: string; id?: string }[]
      }>('orchestration.workerStart', {
        task: task.result.task.id,
        from: lead,
        worktree: `id:${worktreeId}`,
        displayName,
        agent: 'codex',
        timeoutMs: 20_000,
        game: true
      })
      const handle = started.result.effects.find(
        (effect) => effect.kind === 'terminal' && effect.role === 'agent'
      )?.id
      const listed = await client.call<RuntimeTerminalListResult>('terminal.list')
      const terminal = listed.result.terminals.find((one) => one.handle === handle)
      expect(terminal, `the ${ticket} terminal is not listed`).toBeTruthy()
      return { paneKey: `${terminal!.tabId}:${terminal!.leafId}`, worktreeId }
    }
    const knight = await member('ORCA-1142', 'Caballero · ORCA-1142 Keep the look')
    const squire = await member('ORCA-1141', 'Escudero · ORCA-1141 Ask first')
    await addPr(electronApp)
    await client.call('game.ownerAsk', {
      worktreeId: leadWorktreeId,
      terminalHandle: lead,
      ticket: 'ORCA-1141',
      question: '¿Mergeo #14 ahora?',
      options: ['Sí', 'No']
    })
    const postHooks = async (): Promise<void> => {
      await emitCodexHookStatus(endpoint, { ...knight, state: 'working', prompt: 'Work' })
      await emitCodexHookStatus(endpoint, { ...squire, state: 'working', prompt: 'Work' })
    }

    // The Team panel stays closed: the rows read the roster on their own.
    expect(await orcaPage.evaluate(() => window.__store!.getState().rightSidebarOpen)).toBe(false)
    // With a lead running the sidebar opens on the Team view, the roster's one home (ORCA-1652).
    const rail = orcaPage.locator('[data-team-sidebar-rail]')
    await expect(rail.locator('[data-team-rail="team"]')).toHaveAttribute('aria-current', 'page')
    const teamRow = (paneKey: string) =>
      orcaPage.locator(`[data-team-sidebar-agent="${paneKey}"] [data-sidebar-team-row]`)
    // The lead is its team's row: the select button carries both marks (ORCA-1783).
    const leadRow = orcaPage.locator(
      `[data-team-sidebar-agent="${pane.paneKey}"][data-sidebar-team-row="lead"]`
    )
    const knightRow = teamRow(knight.paneKey)
    const squireRow = teamRow(squire.paneKey)
    await expect
      .poll(
        async () => {
          await postHooks()
          return (await knightRow.count()) + (await squireRow.count()) + (await leadRow.count())
        },
        { timeout: 120_000, message: 'the Team view never drew the team rows' }
      )
      .toBe(3)

    // Team's lead row is face, project, name, state and time: no crown or branch icon (ORCA-1783).
    await expect(leadRow.locator('[data-game-lead-crown]')).toHaveCount(0)
    await expect(leadRow.locator('[data-team-row-part="kind"]')).toHaveCount(0)
    await expect(leadRow.locator('[data-team-row-part="project"]')).toHaveText(/\S/)
    await expect(leadRow.locator('[data-team-row-part="name"]')).toHaveText('Castillo')
    // The lead's branch moved to the row's hint, short, not as the `refs/heads/…` game.state
    // carries; CI's git seeds `master`.
    const leadCheckout = await orcaPage.evaluate((id) => {
      const worktree = window.__store!.getState().getKnownWorktreeById(id)!
      return { branch: worktree.branch, main: worktree.isMainWorktree }
    }, leadWorktreeId)
    expect(leadCheckout.branch).toMatch(/^refs\/heads\//)
    await expect(leadRow.locator('[data-team-row-ticket]')).toHaveCount(0)
    await expect(leadRow.locator('[data-team-row-part="age"]')).toHaveText(/\S/)
    await expect(knightRow.locator('[data-team-row-part="name"] b')).toHaveText('Caballero')
    await expect(knightRow.locator('[data-team-row-ticket]')).toHaveText('ORCA-1142')
    await expect(knightRow.locator('[data-team-row-part="kind"]')).toHaveAttribute(
      'data-kind',
      'pr',
      { timeout: 60_000 }
    )
    await expect(knightRow.locator('[data-team-row-part="kind"]')).toHaveAttribute(
      'data-ci-tone',
      'success'
    )
    await expect(squireRow.locator('[data-team-row-part="kind"]')).toHaveAttribute(
      'data-kind',
      'branch'
    )
    await expect(squireRow.locator('[data-status-glyph="question"]')).toBeVisible({
      timeout: 60_000
    })
    // Each row says what its agent does; a waiting member asks in red.
    await expect(knightRow.locator('[data-team-row-part="act"]')).toHaveText(/\S/)
    await expect(squireRow.locator('[data-team-row-part="act"]')).toHaveAttribute('data-asks', '')
    await expect(orcaPage.locator('[data-team-row-part="extra"]')).toHaveCount(0)
    // Members still sit under the lead as worktree children.
    expect(
      await orcaPage.evaluate(
        (ids) =>
          ids.map((id) => window.__store?.getState().worktreeLineageById[id]?.parentWorktreeId),
        [knight.worktreeId, squire.worktreeId]
      )
    ).toEqual([leadWorktreeId, leadWorktreeId])

    const teamBody = orcaPage.locator('[data-team-sidebar]')
    for (const width of WIDTHS) {
      await orcaPage.setViewportSize({ width, height: 720 })
      for (const theme of ['dark', 'light'] as const) {
        await setTheme(orcaPage, theme)
        const where = `${width}px ${theme}`
        // Why the parts, not scrollWidth: the selection fill reaches past the row by design.
        const cutRows = await teamBody.locator('[data-sidebar-team-row]').evaluateAll((list) =>
          list
            .filter((node) => {
              const right = node.getBoundingClientRect().right
              return [...node.querySelectorAll('[data-team-row-part]')].some(
                (part) => part.getBoundingClientRect().right > right + 1
              )
            })
            .map((node) => node.textContent)
        )
        expect(cutRows, `team rows overflow at ${where}`).toEqual([])
        await orcaPage.screenshot({
          animations: 'disabled',
          path: testInfo.outputPath(`rows-team-view-${width}-${theme}.png`)
        })
      }
    }

    // Selecting a member opens its worktree and marks only its row.
    await orcaPage.setViewportSize({ width: 1440, height: 720 })
    await orcaPage.locator(`[data-team-sidebar-agent="${knight.paneKey}"]`).click()
    await expect
      .poll(() => orcaPage.evaluate(() => window.__store!.getState().activeWorktreeId))
      .toBe(knight.worktreeId)
    await expect(orcaPage.locator('[data-team-sidebar-agent][data-current="true"]')).toHaveCount(1)
    await expect(orcaPage.locator(`[data-team-sidebar-agent="${knight.paneKey}"]`)).toHaveAttribute(
      'data-current',
      'true'
    )

    // Workspaces keeps the lead's row and folds its members into one count that opens the Team view.
    await orcaPage.evaluate(
      (id) => window.__store!.getState().setActiveWorktree(id),
      leadWorktreeId
    )
    await rail.locator('[data-team-rail="workspaces"]').click()
    const listLead = worktreeRow(orcaPage, leadWorktreeId).locator('[data-sidebar-team-row="lead"]')
    await expect(listLead).toBeVisible()
    // Why the sidebar scope: the open Team panel on the right also tags its cards with the worktree id.
    await expect(
      orcaPage.locator(`[data-worktree-sidebar] [data-worktree-id="${knight.worktreeId}"]`)
    ).toHaveCount(0)
    const count = orcaPage.locator('[data-sidebar-team-count]')
    await expect(count).toHaveText('2 miembros · Equipo')
    // The lead's own hover card still opens from its list row.
    const hoverCards = orcaPage.locator('[data-slot="hover-card-content"]')
    await orcaPage.mouse.move(0, 0)
    await listLead.hover()
    await expect(
      hoverCards.locator('[data-sidebar-team-hover="lead"] [data-team-hover-title]')
    ).toHaveText(`Castillo · ${leadCheckout.branch.replace(/^refs\/heads\//, '')}`)
    await orcaPage.mouse.move(0, 0)
    await expect(hoverCards).toHaveCount(0)
    for (const theme of ['dark', 'light'] as const) {
      await setTheme(orcaPage, theme)
      await orcaPage.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath(`rows-workspaces-count-1440-${theme}.png`)
      })
    }
    await count.click()
    await expect(rail.locator('[data-team-rail="team"]')).toHaveAttribute('aria-current', 'page')

    // Plain mode names a member by its ticket only and the lead by its role.
    await setTheme(orcaPage, 'dark')
    const game = await orcaPage.evaluate(
      () => window.__store!.getState().settings?.orchestratorGame
    )
    await writeSettings(orcaPage, {
      orchestratorGame: { ...game, panel: { ...game?.panel, look: 'plain' } }
    })
    await expect(knightRow.locator('[data-team-row-part="name"] b')).toHaveText('ORCA-1142', {
      timeout: 60_000
    })
    // Plain mode leaves the lead's name out: its project already names the team.
    await expect(leadRow.locator('[data-team-row-part="name"]')).toHaveCount(0)
    await expect(leadRow.locator('[data-team-row-part="project"]')).toHaveText(/\S/)
    await orcaPage.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath('rows-plain-1440-dark.png')
    })
  } finally {
    agent.dispose()
  }
})
