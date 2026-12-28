import type { ElectronApplication, Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import {
  expandHomeScene,
  homeMembers,
  needsYou,
  openLeadHome,
  openMemberHome,
  openTeamInbox
} from './helpers/agent-home'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { createStdinLoggingAgent } from './helpers/game-member-stdin-agent'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { OrchestratorGameState } from '../../src/shared/orchestrator-game-state'
import type { RuntimeTerminalListResult } from '../../src/shared/runtime-types'

const WIDTHS = [1440, 768, 390, 320]
const STYLES = ['figures', 'office', 'pixel'] as const
const COMMAND = 'npx vitest run terminal-role'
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

// Why: E2E has no Jev plugin and no PR provider, so the Advisor row and a PR are added to the
// real game.state on its way to the renderer; everything else is what the runtime reports.
async function addAdvisorAndPr(app: ElectronApplication): Promise<void> {
  await app.evaluate(({ ipcMain }) => {
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, Call> })._invokeHandlers
    const real = handlers.get('runtime:call')!
    ipcMain.removeHandler('runtime:call')
    ipcMain.handle('runtime:call', async (event, args: { method: string }) => {
      const response = await real(event, args)
      if (args.method !== 'game.state' || !Array.isArray(response.result?.agents)) {
        return response
      }
      const agents = (response.result.agents as { isLeader?: boolean; displayName?: string }[]).map(
        (one) =>
          one.isLeader
            ? {
                ...one,
                advisor: {
                  model: 'Opus 5.5',
                  effort: 'medium',
                  pinned: { model: false, effort: false },
                  line: 'Watching the CI of #923',
                  previous: null
                }
              }
            : one.displayName?.includes('ORCA-1142')
              ? {
                  ...one,
                  // Why: the audit's 320 clip was a name beside a long host name (ORCA-1098).
                  remote: { host: 'orca-contabo', stateKnown: true },
                  review: {
                    provider: 'github',
                    number: 924,
                    title: 'Keep the look',
                    url: 'https://github.com/o/r/pull/924',
                    state: 'open',
                    ci: 'failure'
                  }
                }
              : one
      )
      return { ...response, result: { ...response.result, agents } }
    })
  })
}

// ORCA-1094: the cards name the lead from Settings and members after their character, draw each
// face as the scene does, mark needs-you with V28's `?` and working with a spinner, and show what
// the tool works on.
test('Team cards carry names, live detail and V28 status marks', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(420_000)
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
    const repoId = await orcaPage.evaluate(() => {
      const state = window.__store!.getState()
      return state.getKnownWorktreeById(state.activeWorktreeId!)!.repoId
    })
    await writeSettings(orcaPage, {
      uiLanguage: 'es',
      defaultTuiAgent: 'codex',
      agentCmdOverrides: { codex: agent.command },
      agentDefaultArgs: { codex: '' },
      orchestratorGameProjects: { [repoId]: { orchestrator: { label: 'Alfred' } } },
      // Why: the panel draws no Jev row with the plugin system off.
      pluginSystemEnabled: true
    })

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
      prompt: 'Lead the team',
      // Why: the lead's card names the model its own session reports, never a hand-made launch.
      model: 'claude-opus-5-5'
    })

    const run = await client.call<{ run: { id: string } }>('orchestration.runCreate', {
      objective: 'Card identity',
      from: lead
    })
    // Why: workerStart resolves `id:` through the runtime, which can list the worktree after the renderer.
    await expect
      .poll(async () => {
        const listed = await client.call<{ worktrees: { id: string }[] }>('worktree.list', {})
        return listed.result.worktrees.some((one) => one.id === worktreeId)
      })
      .toBe(true)
    const member = async (ticket: string, displayName: string) => {
      const task = await client.call<{ task: { id: string } }>('orchestration.taskCreate', {
        spec: `Work on ${ticket}`,
        // Why both: `game launch` names the task and the worker with the same `Name · ticket` title.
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
        timeoutMs: 20_000
      })
      const handle = started.result.effects.find(
        (effect) => effect.kind === 'terminal' && effect.role === 'agent'
      )?.id
      const listed = await client.call<RuntimeTerminalListResult>('terminal.list')
      const terminal = listed.result.terminals.find((one) => one.handle === handle)
      expect(terminal, `the ${ticket} terminal is not listed`).toBeTruthy()
      return { paneKey: `${terminal!.tabId}:${terminal!.leafId}`, worktreeId: terminal!.worktreeId }
    }
    // Why: the scene's Spanish names beside a four-digit ticket were cut at 390 (ORCA-1142).
    const runner = await member('ORCA-1142', 'Caballero · ORCA-1142 Keep the look')
    const asker = await member('ORCA-1141', 'Escudero · ORCA-1141 Ask first')
    const postHooks = async (): Promise<void> => {
      await emitCodexHookStatus(endpoint, {
        ...runner,
        state: 'working',
        tool: 'Bash',
        toolInput: { command: COMMAND }
      })
      await emitCodexHookStatus(endpoint, { ...asker, state: 'working', prompt: 'Work' })
    }
    await client.call('game.ownerAsk', {
      worktreeId,
      terminalHandle: lead,
      ticket: 'ORCA-1141',
      question: '¿Mergeo #14 ahora?',
      options: ['Sí', 'No']
    })
    await expect
      .poll(
        async () => {
          await postHooks()
          const state = (
            await client.call<OrchestratorGameState>('game.state', {
              worktreeId,
              terminalHandle: lead,
              paneKey: pane.paneKey
            })
          ).result
          return state.agents.find((one) => one.toolInput === COMMAND) !== undefined
        },
        { timeout: 90_000, message: 'game.state never carried the Bash command' }
      )
      .toBe(true)

    await addAdvisorAndPr(electronApp)
    // The Team tab's cards are the lead Home's header and its member rows (ORCA-1652); the
    // advisor's header mark left the Home in 3da83296bfd.
    const panel = await openLeadHome(orcaPage)
    const leadCard = panel.locator('[data-agent-home-header]')
    const cards = homeMembers(orcaPage)
    await expect(cards).toHaveCount(2, { timeout: 90_000 })
    await postHooks()

    await expect(leadCard).toContainText('Alfred')
    // The lead asked about ORCA-1141, but its Home reads its own state, working, never the question
    // nor a member's command: Needs you and Bandeja's Pending hold the question (ORCA-1783).
    await expect(leadCard.locator('[data-agent-home-line]')).toHaveText('Trabajando')
    await expect(leadCard).not.toContainText('Ejecutando un comando')
    await openTeamInbox(orcaPage, 'pending')
    await expect(
      needsYou(orcaPage).locator('[data-game-owner-question]').filter({ hasText: 'ORCA-1141' })
    ).toContainText('¿Mergeo #14 ahora?')
    await openLeadHome(orcaPage)
    // The model sits in the header's facts line in the UI font now, not mono (ORCA-1652 contract).
    await expect(panel.locator('[data-agent-home-meta] [data-team-model]')).toContainText(
      'Opus 5.5'
    )
    await expect(panel.locator('[data-agent-home-meta] [data-team-model]')).not.toHaveCSS(
      'font-family',
      /mono/i
    )
    // Why by key: a member row never prints its raw ticket id (owner rule, the duplicate guard).
    const knight = panel.locator(`[data-agent-home-member="${runner.paneKey}"]`)
    const squire = panel.locator(`[data-agent-home-member="${asker.paneKey}"]`)
    await expect(knight).toContainText('Caballero')
    await expect(knight).not.toContainText('Keep the look')
    // Why words: rows read one status in words, never the shell command (ORCA-1652 coherence).
    // What it does is the open card's detail: a Team now card expands in place (7feededaee2).
    await knight.locator('[data-agent-home-row-toggle]').click()
    const knightDetail = knight.locator('[data-agent-home-row-detail]')
    await expect(knightDetail).toContainText('Ejecutando un comando', { timeout: 30_000 })
    await expect(knight).toContainText('Trabajando')
    await expect(knight).not.toContainText(COMMAND)
    await expect(knight.locator('[data-status-glyph]')).toHaveAttribute(
      'data-status-glyph',
      'spinner'
    )
    await expect(squire).toContainText('Escudero')
    await expect(squire.locator('[data-status-glyph]')).toHaveAttribute(
      'data-status-glyph',
      'question'
    )

    const setStyle = async (style: (typeof STYLES)[number]): Promise<void> => {
      const game = await orcaPage.evaluate(
        () => window.__store!.getState().settings?.orchestratorGame
      )
      await writeSettings(orcaPage, {
        orchestratorGame: { ...game, panel: { ...game?.panel, style, diorama: false } }
      })
    }
    // V28 draws each card's face as the scene draws that character, in every style: the lead's and
    // the two members'. Why not every canvas: the advisor's mark in the header (7b0bd2cf413) has one too.
    const faces = panel.locator(
      '[data-agent-home-open="avatar"] canvas[data-team-face], [data-agent-home-member] canvas[data-team-face]'
    )
    for (const style of STYLES) {
      await setStyle(style)
      await expect(panel.locator(`[data-team-scene="${style}"]`)).toBeVisible()
      await expect(faces).toHaveCount(3)
      await expect
        .poll(() =>
          faces.evaluateAll((list) =>
            list.map((node) => {
              const canvas = node as HTMLCanvasElement
              const data = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
              return data.data.some((value, index) => index % 4 === 3 && value > 0)
            })
          )
        )
        .toEqual([true, true, true])
      await panel.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath(`faces-${style}.png`)
      })
    }

    // Names stay whole in every style, and beside a scrollbar. Why the style: macOS overlays its
    // bar; Windows, Linux and a Mac with a mouse take its width from every card.
    await orcaPage.addStyleTag({
      content: '[data-agent-home] { scrollbar-width: auto; scrollbar-color: auto }'
    })
    // Why the full scene: the Home is shorter than the old list, so only a tall band makes it scroll.
    await expandHomeScene(orcaPage)
    for (const [style, width] of STYLES.flatMap((one) => WIDTHS.map((w) => [one, w] as const))) {
      await setStyle(style)
      await orcaPage.setViewportSize({ width, height: 640 })
      for (const theme of ['dark', 'light'] as const) {
        await setTheme(orcaPage, theme)
        const where = `${style} at ${width}px ${theme}`
        const bar = await panel.evaluate((node: HTMLElement) => node.offsetWidth - node.clientWidth)
        expect(bar, `the list does not scroll: ${where}`).toBeGreaterThan(0)
        const overflow = await panel.evaluate((node) => node.scrollWidth - node.clientWidth)
        expect(overflow, `panel overflows: ${where}`).toBeLessThanOrEqual(0)
        const names = panel
          .locator('[data-agent-home-title]')
          .or(knight.getByText('Caballero', { exact: true }))
          .or(squire.getByText('Escudero', { exact: true }))
        // Why a count: a selector that finds no name would pass the cut check below with nothing read.
        await expect(names).toHaveCount(3)
        const cutNames = await names.evaluateAll((list) =>
          list.filter((node) => node.scrollWidth > node.clientWidth).map((node) => node.textContent)
        )
        expect(cutNames, `names cut: ${where}`).toEqual([])
        // Why: so both members' cards show whole, clear of the floating terminal button.
        await squire.evaluate((node) => node.scrollIntoView({ block: 'start' }))
        await panel.screenshot({
          animations: 'disabled',
          path: testInfo.outputPath(`cards-${style}-${width}-${theme}.png`)
        })
      }
    }

    await orcaPage.setViewportSize({ width: 1440, height: 900 })
    await setTheme(orcaPage, 'dark')
    await openMemberHome(orcaPage, { paneKey: runner.paneKey })
    await expect(panel.locator('[data-team-pr-chip] [data-status-tone]')).toHaveAttribute(
      'data-status-tone',
      'attention'
    )
    await panel.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath('cards-expanded.png')
    })
  } finally {
    agent.dispose()
  }
})
