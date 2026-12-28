import type { ElectronApplication, Locator, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { createStdinLoggingAgent } from './helpers/game-member-stdin-agent'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import {
  agentHome,
  homeMembers,
  needsYou,
  openLeadHome,
  openMemberHome,
  showTeamView
} from './helpers/agent-home'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { OrchestratorGameState } from '../../src/shared/orchestrator-game-state'
import type { RuntimeTerminalListResult } from '../../src/shared/runtime-types'
import { teamLocalHostLabel } from './helpers/team-local-host-label'

const WIDTHS = [1440, 768, 390, 320]
// The panel's sustained window (60 s) plus the 20 s poll that lands past it, with room to spare.
const SUSTAINED_ERROR_TIMEOUT_MS = 120_000
const COPY = {
  en: {
    answer: 'Answer in Inbox',
    lead: 'Lead',
    open: /^Open (.+'s )?terminal$/,
    awaited: 'Waiting for you',
    // Why apart: a status reads one word or two in a header; a row says what the agent is doing.
    asks: 'Waiting for your answer',
    noTeam: 'Your work',
    readError: 'Could not read the team',
    readErrorText: 'Orca is not responding in this project. Try again.',
    retry: 'Try again',
    updating: 'Updating the team…'
  },
  es: {
    answer: 'Responder en la Bandeja',
    // Why not Líder: an unnamed lead keeps the name it first had across a language switch
    // (ORCA-1304; team-panel-lead-one-name.spec.ts).
    lead: 'Lead',
    open: /^Abrir (la )?terminal( de .+)?$/,
    awaited: 'Te espera',
    asks: 'Esperando tu respuesta',
    noTeam: 'Tu trabajo',
    readError: 'No se pudo leer el equipo',
    readErrorText: 'Orca no responde en este proyecto. Vuelve a intentarlo.',
    retry: 'Reintentar',
    updating: 'Actualizando el equipo…'
  }
} as const

async function setTheme(page: Page, theme: 'light' | 'dark'): Promise<void> {
  await writeSettings(page, { theme })
  await expect
    .poll(async () =>
      page.evaluate(() => (document.documentElement.classList.contains('dark') ? 'dark' : 'light'))
    )
    .toBe(theme)
}

type RuntimeCall = (event: unknown, args: { method: string }) => Promise<unknown>
type ReadRig = typeof globalThis & { __teamReadFails?: boolean; __teamReads?: number }

/** Fails the panel's game.state as a host that stopped answering does; the CLI client is untouched. */
async function wrapPanelReads(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    const rig = globalThis as ReadRig
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, RuntimeCall> })
      ._invokeHandlers
    const real = handlers.get('runtime:call')!
    ipcMain.removeHandler('runtime:call')
    ipcMain.handle('runtime:call', async (event, args: { method: string }) => {
      if (args.method === 'game.state') {
        rig.__teamReads = (rig.__teamReads ?? 0) + 1
      }
      if (args.method === 'game.state' && rig.__teamReadFails) {
        throw new Error('host did not answer')
      }
      return real(event, args)
    })
  })
}

const failPanelReads = (app: ElectronApplication, fails: boolean): Promise<void> =>
  app.evaluate((_, next) => {
    ;(globalThis as ReadRig).__teamReadFails = next
  }, fails)

/** How many game.state reads the panel has made, failed or not. */
const panelReads = (app: ElectronApplication): Promise<number> =>
  app.evaluate(() => (globalThis as ReadRig).__teamReads ?? 0)

/** Every language, width and theme, after checking the screen means what the name says. */
async function captureEvery(
  page: Page,
  outputPath: (name: string) => string,
  name: string,
  box: Locator,
  check: (language: 'en' | 'es') => Promise<void>
): Promise<void> {
  for (const language of ['en', 'es'] as const) {
    await writeSettings(page, { uiLanguage: language })
    await check(language)
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 })
      for (const theme of ['dark', 'light'] as const) {
        await setTheme(page, theme)
        // A card wider than the panel is cut, and the person cannot read the member's line.
        const overflow = await box.evaluate((node) => node.scrollWidth - node.clientWidth)
        expect(
          overflow,
          `${name} overflows at ${width}px ${theme} ${language}`
        ).toBeLessThanOrEqual(0)
        await page.screenshot({
          animations: 'disabled',
          path: outputPath(`${name}-${language}-${width}-${theme}.png`)
        })
      }
    }
  }
  await writeSettings(page, { uiLanguage: 'en' })
  await page.setViewportSize({ width: 1440, height: 900 })
}

// The Team tab draws the lead and members the runtime itself reports; nothing is seeded into the
// panel (ORCA-1050). A real lead pane, real orchestration members and a real owner question.
test('the lead Home and Team view show the live lead and its members from the lead game state', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(600_000)
  const agent = createStdinLoggingAgent()
  try {
    await waitForSessionReady(orcaPage)
    const worktreeId = await waitForActiveWorktree(orcaPage)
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
    await writeSettings(orcaPage, {
      uiLanguage: 'en',
      defaultTuiAgent: 'codex',
      agentCmdOverrides: { codex: agent.command },
      agentDefaultArgs: { codex: '' }
    })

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
    // The lead's agent row is posted the way Orca's hooks do; main attaches its terminal handle.
    await emitCodexHookStatus(endpoint, {
      paneKey: pane.paneKey,
      worktreeId,
      state: 'working',
      prompt: 'Lead the team'
    })

    const run = await client.call<{ run: { id: string } }>('orchestration.runCreate', {
      objective: 'Team tab',
      from: lead
    })
    const member = async (ticket: string) => {
      const task = await client.call<{ task: { id: string } }>('orchestration.taskCreate', {
        spec: `Work on ${ticket}`,
        taskTitle: ticket,
        run: run.result.run.id,
        callerTerminalHandle: lead
      })
      const started = await client.call<{
        effects: { kind: string; role?: string; id?: string }[]
      }>('orchestration.workerStart', {
        task: task.result.task.id,
        from: lead,
        worktree: `id:${worktreeId}`,
        displayName: ticket,
        agent: 'codex',
        timeoutMs: 20_000
      })
      const handle = started.result.effects.find(
        (effect) => effect.kind === 'terminal' && effect.role === 'agent'
      )?.id
      expect(handle, `workerStart opened no agent terminal for ${ticket}`).toBeTruthy()
      const listed = await client.call<RuntimeTerminalListResult>('terminal.list')
      const terminal = listed.result.terminals.find((one) => one.handle === handle)
      expect(terminal, `the ${ticket} terminal is not listed`).toBeTruthy()
      return {
        paneKey: `${terminal!.tabId}:${terminal!.leafId}`,
        worktreeId: terminal!.worktreeId
      }
    }
    const members = [await member('ORCA-12'), await member('ORCA-14')]
    const postMemberHooks = async (): Promise<void> => {
      for (const one of members) {
        await emitCodexHookStatus(endpoint, { ...one, state: 'working', prompt: 'Work' })
      }
    }
    await client.call('game.ownerAsk', {
      worktreeId,
      terminalHandle: lead,
      ticket: 'ORCA-14',
      question: 'Merge #14 now?',
      options: ['Yes', 'No']
    })

    // The runtime itself must report both members before the panel is judged.
    await expect
      .poll(
        async () => {
          await postMemberHooks()
          const state = (
            await client.call<OrchestratorGameState>('game.state', {
              worktreeId,
              terminalHandle: lead,
              paneKey: pane.paneKey
            })
          ).result
          return state.agents.filter((one) => one.isMember && !one.isLeader).length
        },
        { timeout: 90_000, message: 'game.state never listed the two members' }
      )
      .toBe(2)

    // A live lead whose game.state fails: first the quiet line, the error only once it is sustained,
    // and never the user's own sessions (ORCA-1199). The Team tab's notice is the lead Home's now;
    // the left Team view shows it only while that Home is closed (ORCA-1652).
    await wrapPanelReads(electronApp)
    await failPanelReads(electronApp, true)
    await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarOpen(true))
    const left = await showTeamView(orcaPage)
    const home = agentHome(orcaPage)
    const cards = homeMembers(orcaPage)
    const leadHeader = home.locator('[data-agent-home-header]')
    const readError = async (
      box: Locator,
      language: 'en' | 'es',
      timeout = 5_000
    ): Promise<void> => {
      await expect(box).toContainText(COPY[language].readError, { timeout })
      await expect(box).toContainText(COPY[language].readErrorText)
      await expect(box.getByRole('button', { name: COPY[language].retry })).toBeVisible()
      await expect(box).not.toContainText('runtime:call')
      await expect(box).not.toContainText(COPY[language].noTeam)
    }
    /** A miss short of the sustained window: the quiet line, in each language, and no alarm. */
    const updatingQuietly = async (box: Locator, name: string): Promise<void> => {
      // Why one theme per language pass: every settings write costs time inside the sustained window.
      for (const theme of ['dark', 'light'] as const) {
        await setTheme(orcaPage, theme)
        for (const language of ['en', 'es'] as const) {
          await writeSettings(orcaPage, { uiLanguage: language })
          await expect(
            box.getByRole('status').filter({ hasText: COPY[language].updating })
          ).toBeVisible({ timeout: 40_000 })
          await expect(box).not.toContainText(COPY[language].readError)
          await expect(box.getByRole('button', { name: COPY[language].retry })).toHaveCount(0)
          await expect(box).not.toContainText(COPY[language].noTeam)
          await expect(box).not.toContainText('runtime:call')
          for (const width of WIDTHS) {
            await orcaPage.setViewportSize({ width, height: 900 })
            await orcaPage.screenshot({
              animations: 'disabled',
              path: testInfo.outputPath(`${name}-${language}-${width}-${theme}.png`)
            })
          }
        }
      }
      await writeSettings(orcaPage, { uiLanguage: 'en' })
      await orcaPage.setViewportSize({ width: 1440, height: 900 })
    }
    await openLeadHome(orcaPage)
    await updatingQuietly(home, 'read-updating-first')
    await readError(home, 'en', SUSTAINED_ERROR_TIMEOUT_MS)
    await expect(home).not.toContainText(COPY.en.updating)
    await captureEvery(
      orcaPage,
      testInfo.outputPath.bind(testInfo),
      'read-error-first',
      home,
      (language) => readError(home, language)
    )
    // Why Retry while reads still fail: the view also re-reads on its 20 s poll and on main's change
    // events, so once reads succeed it recovers on its own; the read within a second is Retry's (ORCA-1184).
    // Why at least one, not exactly one: a poll or change event landing in that second adds a read
    // that Retry's own read does not cancel (ORCA-1464).
    const readsBefore = await panelReads(electronApp)
    await home.getByRole('button', { name: COPY.en.retry }).click()
    await expect
      .poll(() => panelReads(electronApp), {
        timeout: 1_000,
        message: 'Retry made no game.state read'
      })
      .toBeGreaterThan(readsBefore)
    await expect(home).toContainText(COPY.en.readError)
    await failPanelReads(electronApp, false)
    // Why wait for the error to clear: the kept rows pass the checks below before any read succeeds,
    // and an unbroken failure streak turns the reopen's first miss into the error (ORCA-1465).
    await expect(home).not.toContainText(COPY.en.readError, { timeout: 60_000 })
    await expect(home.getByRole('status').filter({ hasText: COPY.en.updating })).toHaveCount(0)

    await openLeadHome(orcaPage)
    await expect(leadHeader.locator('[data-agent-home-title]')).toContainText(COPY.en.lead, {
      timeout: 90_000
    })
    await expect(cards).toHaveCount(2, { timeout: 60_000 })
    // Why by key: a member row never prints its raw ticket id (owner rule, the duplicate guard).
    const cardOf = (one: { paneKey: string }): Locator =>
      home.locator(`[data-agent-home-member="${one.paneKey}"]`)
    await expect(cardOf(members[0]!)).toHaveCount(1)
    await expect(cardOf(members[1]!)).toHaveCount(1)
    // Needs you's count reads on the Home's one line; Bandeja holds the question (ORCA-1652).
    await expect(home.locator('[data-agent-home-needs-you-line]')).toHaveText('1 needs you')

    await captureEvery(
      orcaPage,
      testInfo.outputPath.bind(testInfo),
      'team-home',
      home,
      async (language) => {
        await expect(home).toHaveAttribute('data-agent-home-role', 'lead')
        // The red tone says ORCA-14 needs the user, so its line must say so too; the row never
        // prints its raw ticket id (owner rule, the duplicate guard).
        const asking = cardOf(members[1]!)
        await expect(asking).toContainText(COPY[language].asks)
        await expect(asking).not.toContainText(/Working|Trabajando/)
        await expect(asking).not.toContainText('ORCA-14')
      }
    )

    // Reopening the Home starts a new read; a host that stopped answering must not cost the team.
    await failPanelReads(electronApp, true)
    const readsBeforeReopen = await panelReads(electronApp)
    await orcaPage.evaluate(() => window.__store!.getState().setRightSidebarTab('explorer'))
    // Why wait for the unmount: Explorer's lazy chunk suspends the switch, and a switch back before
    // it lands keeps the same Home, which starts no read (ORCA-1465).
    await expect(home).toHaveCount(0)
    await openLeadHome(orcaPage)
    await expect
      .poll(() => panelReads(electronApp), {
        message: 'the reopened Home made no game.state read'
      })
      .toBeGreaterThan(readsBeforeReopen)
    await updatingQuietly(home, 'read-updating-team-kept')
    await expect(leadHeader).toBeVisible()
    await expect(cards).toHaveCount(2)
    await readError(home, 'en', SUSTAINED_ERROR_TIMEOUT_MS)
    await captureEvery(
      orcaPage,
      testInfo.outputPath.bind(testInfo),
      'read-error-team-kept',
      home,
      async (language) => {
        await readError(home, language)
        await expect(leadHeader).toBeVisible()
        await expect(cards).toHaveCount(2)
      }
    )
    const readsBeforeSecondRetry = await panelReads(electronApp)
    await home.getByRole('button', { name: COPY.en.retry }).click()
    await expect.poll(() => panelReads(electronApp)).toBeGreaterThan(readsBeforeSecondRetry)
    await failPanelReads(electronApp, false)
    // Why retry until clear: the next poll can beat the click, and clears the error just the same.
    await expect(async () => {
      const retry = home.getByRole('button', { name: COPY.en.retry })
      if (await retry.isVisible()) {
        await retry.click({ timeout: 1_000 })
      }
      await expect(home).not.toContainText(COPY.en.readError, { timeout: 2_000 })
    }).toPass({ timeout: 30_000 })
    await expect(cards).toHaveCount(2)

    // Display and Plain come from the real panel look setting: no scene slot, agents by role.
    const setLook = async (look: 'game' | 'display' | 'plain'): Promise<void> => {
      const game = await orcaPage.evaluate(
        () => window.__store!.getState().settings?.orchestratorGame
      )
      await writeSettings(orcaPage, {
        orchestratorGame: { ...game, panel: { ...game?.panel, look } }
      })
    }
    // ORCA-1304: with no Lead name the lead is "Lead", never a roster name or the worktree.
    const rosterName = 'Elaine'
    await expect(home.locator('[data-team-scene]')).toHaveCount(1)
    await expect(leadHeader).toContainText('Lead')
    await expect(leadHeader).not.toContainText(rosterName)
    for (const look of ['display', 'plain'] as const) {
      await setLook(look)
      await expect(home.locator('[data-team-scene]')).toHaveCount(0)
      // Display adds its metrics carousel above the lead; Plain draws none.
      await expect(home.locator('[aria-roledescription="carousel"]')).toHaveCount(
        look === 'display' ? 1 : 0
      )
      await expect(leadHeader).not.toContainText(rosterName)
      // ORCA-1094 row 5: as V28 draws Plain and Display, members sit indented under the lead with
      // their status in a column of its own, left of the text; the left Team view nests them now.
      const layout = await left.evaluate((node) => {
        const leftOf = (el: Element | null | undefined) =>
          el?.getBoundingClientRect().left ?? Number.NaN
        // Why the lead's project: its row draws no crown since ORCA-1783, and the lead's name only in
        // the game look. Why one compound selector: the lead's row carries both marks on one button.
        const lead = '[data-team-sidebar-agent][data-sidebar-team-row="lead"]'
        const badge = node.querySelector(`${lead} [data-team-row-part="project"]`)
        const rows = [...node.querySelectorAll('[data-team-sidebar-agent]')]
          .filter(
            (row) => !row.matches(lead) && !row.querySelector('[data-sidebar-team-row="lead"]')
          )
          .map((row) => {
            const text = row.querySelector('[data-team-row-part="name"]')
            const glyph = row.querySelector('[data-agent-avatar]')
            return {
              indent: leftOf(text) - leftOf(badge),
              glyphRight: glyph?.getBoundingClientRect().right ?? Number.NaN,
              textLeft: leftOf(text)
            }
          })
        return { anchored: badge !== null, rows }
      })
      // Why first: with no anchor every indent is NaN, and NaN >= 16 says nothing of where it failed.
      expect(layout.anchored, `the lead row's project name in ${look}`).toBe(true)
      expect(layout.rows.length, `members in ${look}`).toBeGreaterThan(0)
      for (const row of layout.rows) {
        expect(row.indent, `member indent in ${look}`).toBeGreaterThanOrEqual(16)
        expect(row.glyphRight, `status column in ${look}`).toBeLessThanOrEqual(row.textLeft)
      }
      for (const language of ['en', 'es'] as const) {
        await writeSettings(orcaPage, { uiLanguage: language })
        await expect(leadHeader).toContainText(COPY[language].lead)
        for (const width of WIDTHS) {
          await orcaPage.setViewportSize({ width, height: 900 })
          for (const theme of ['dark', 'light'] as const) {
            await setTheme(orcaPage, theme)
            const overflow = await home.evaluate((node) => node.scrollWidth - node.clientWidth)
            expect(
              overflow,
              `${look} overflows at ${width}px ${theme} ${language}`
            ).toBeLessThanOrEqual(0)
            await orcaPage.screenshot({
              animations: 'disabled',
              path: testInfo.outputPath(`team-look-${look}-${language}-${width}-${theme}.png`)
            })
          }
        }
      }
    }
    await setLook('game')
    await expect(home.locator('[data-team-scene]')).toHaveCount(1)

    await writeSettings(orcaPage, { uiLanguage: 'en' })
    await orcaPage.setViewportSize({ width: 1440, height: 900 })
    // A click on a member only opens its Home (ORCA-1300); its terminal icon opens the terminal.
    const activeTab = (): Promise<string | null> =>
      orcaPage.evaluate(() => window.__store!.getState().activeTabId)
    const tabBefore = await activeTab()
    // Why the card's own way in: a Team now card expands on click; its Home opens from its icon.
    await openMemberHome(orcaPage, { paneKey: members[1]!.paneKey })
    expect(await activeTab()).toBe(tabBefore)
    // The asker's answer waits in the lead's Bandeja, which its Home opens (ORCA-1652).
    await home.getByRole('button', { name: COPY.en.answer }).click()
    await expect(needsYou(orcaPage)).toBeVisible()
    await openMemberHome(orcaPage, { paneKey: members[1]!.paneKey })
    await home
      .locator('[data-agent-home-header]')
      .getByRole('button', { name: COPY.en.open })
      .click()
    await expect.poll(activeTab).toBe(members[1].paneKey.split(':')[0])
    await captureEvery(
      orcaPage,
      testInfo.outputPath.bind(testInfo),
      'member-home-open',
      home,
      async (language) => {
        const detail = home.locator('[data-team-card-detail]')
        await expect(detail).toBeVisible()
        await expect(home.getByRole('button', { name: COPY[language].open })).toHaveCount(1)
        await expect(detail.getByRole('button', { name: COPY[language].answer })).toBeVisible()
        // Each fact once: the header shows model, phase, time and host, so the grid does not.
        await expect(detail.locator('[data-team-detail]')).toHaveCount(
          (await detail.locator('[data-team-detail="tool"]').count()) + 1
        )
        await expect(detail.locator('[data-team-detail="branch"] code')).not.toContainText(
          'refs/heads/'
        )
        await expect(detail.locator('[data-team-detail="branch"] code')).not.toBeEmpty()
        // A detail wider than the Home is cut; the open Home's surface must fit it too.
        const spill = await detail.evaluate((node) => {
          const homeBox = node.closest('[data-agent-home]')!.getBoundingClientRect()
          return node.getBoundingClientRect().right - homeBox.right
        })
        expect(spill).toBeLessThanOrEqual(0)
      }
    )

    await writeSettings(orcaPage, { uiLanguage: 'en' })
    const askerTab = members[1].paneKey.split(':')[0]
    // Why by tab, not :visible: where both sidebars leave the center 0px wide, the header clips to 0.
    const header = orcaPage.locator(
      `[data-terminal-overlay-tab-id="${askerTab}"] [data-team-member-header]`
    )
    await expect(header).toBeVisible()
    await expect(orcaPage.locator('[data-team-member-header]:visible')).toHaveCount(1)
    await expect(header).toContainText(teamLocalHostLabel())
    expect((await header.innerText()).match(/ORCA-14/g)).toHaveLength(1)
    await expect(home).toBeVisible()
    for (const language of ['en', 'es'] as const) {
      await writeSettings(orcaPage, { uiLanguage: language })
      await expect(header).toContainText(COPY[language].awaited)
      for (const width of WIDTHS) {
        await orcaPage.setViewportSize({ width, height: 900 })
        for (const theme of ['dark', 'light'] as const) {
          await setTheme(orcaPage, theme)
          const fit = await header.evaluate((node) => {
            const slot = node.parentElement!.getBoundingClientRect()
            return {
              spill: node.getBoundingClientRect().right - slot.right,
              slot: Math.round(slot.width),
              hidden: node.scrollWidth - node.clientWidth
            }
          })
          testInfo.annotations.push({
            type: 'member-header',
            description: `${language} ${width} ${theme}: slot ${fit.slot}px, hidden ${fit.hidden}px`
          })
          const where = `${width}px ${theme} ${language}`
          expect(fit.spill, `header spills out of the center at ${where}`).toBeLessThanOrEqual(0)
          // Why 300: narrower, both sidebars leave the center terminal itself without columns.
          if (fit.slot >= 300) {
            expect(fit.hidden, `header cuts its facts at ${where}`).toBeLessThanOrEqual(0)
          }
          await orcaPage.screenshot({
            animations: 'disabled',
            path: testInfo.outputPath(`member-header-${language}-${width}-${theme}.png`)
          })
        }
      }
    }

    // Why after the pane header: the count has no home yet (ORCA-1652 report), so it fails last.
    // Subagents are helpers inside the member's session: a live count on its row, a nested row each.
    await orcaPage.evaluate((paneKey) => {
      window.__store!.setState((state) => ({
        agentStatusByPaneKey: window.__agentStatusesFrom!({
          ...Object.fromEntries(state.agentStatusByPaneKey.entries()),
          [paneKey]: {
            ...state.agentStatusByPaneKey.get(paneKey)!,
            subagents: [
              { id: 'a1', description: 'Map sidebar rows', state: 'working', startedAt: 1 },
              {
                id: 'a2',
                description: 'Inventory sidebar features',
                state: 'working',
                startedAt: 2
              },
              { id: 'a3', agentType: 'Explore', state: 'idle', startedAt: 3 }
            ]
          }
        })
      }))
    }, members[1].paneKey)
    await captureEvery(
      orcaPage,
      testInfo.outputPath.bind(testInfo),
      'member-helpers',
      home,
      async (language) => {
        await expect(home.locator('[data-team-helpers]')).toHaveText(
          language === 'en' ? '2 helpers' : '2 ayudantes'
        )
        await expect(home.locator('[data-team-subagent]')).toHaveCount(3)
      }
    )
    // The gear leaves the Home for Settings, so it runs last, back in English at full width.
    await writeSettings(orcaPage, { uiLanguage: 'en' })
    await orcaPage.setViewportSize({ width: 1440, height: 900 })
    await openLeadHome(orcaPage)
    await home.locator('[data-agent-home-settings]').click()
    const gameSection = orcaPage.locator('[id^="repo-"][id$="-game"]')
    await expect(gameSection).toBeVisible({ timeout: 15_000 })
    // Why the top: the section already shows low on the project page without being scrolled to.
    await expect
      .poll(async () => (await gameSection.boundingBox())?.y, { timeout: 15_000 })
      .toBeLessThan(200)
  } finally {
    agent.dispose()
  }
})
