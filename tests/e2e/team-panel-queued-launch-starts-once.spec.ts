/**
 * ORCA-1172: a queued launch that starts is one card, never a paused card beside the running one,
 * and a paused card's Remove frees only that saved record, asked first, at every panel width.
 */
import { test, expect } from './helpers/orca-app'
import { homeMembers, openLeadHome } from './helpers/agent-home'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { createStdinLoggingAgent } from './helpers/game-member-stdin-agent'
import { waitForRuntimeWorktree } from './helpers/game-cycle-contract'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { OrchestratorGameState } from '../../src/shared/orchestrator-game-state'

const TICKET = 'ORCA-7'
const NAME = `Ginebra · ${TICKET}`

type Worker = {
  dispatchId: string
  taskId?: string
  agentTerminalHandle: string | null
}

test('a queued launch that starts is one card, and its paused card removes only its record', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(300_000)
  const leadAgent = createStdinLoggingAgent()
  const memberAgent = createStdinLoggingAgent()
  try {
    await waitForSessionReady(orcaPage)
    await orcaPage.evaluate(() => window.api.ui.set({ starNagCompleted: true }))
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
    // Why an override: the login shell's PATH puts a real codex ahead of any fixture dir.
    await writeSettings(orcaPage, {
      uiLanguage: 'en',
      agentCmdOverrides: { codex: memberAgent.command },
      agentDefaultArgs: { codex: '' }
    })
    await client.call('terminal.send', {
      terminal: lead,
      text: leadAgent.command,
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
    const hooks = await readHookEndpoint(electronApp)
    await emitCodexHookStatus(hooks, {
      paneKey: pane.paneKey,
      worktreeId,
      state: 'done',
      lastAssistantMessage: 'Ok'
    })
    await waitForRuntimeWorktree(client, worktreeId)

    // Why a STOP: it holds a real start in the setup queue until it clears (ORCA-1484).
    await client.call('game.stopSwitch', { terminalHandle: lead, set: true })
    const run = await client.call<{ run: { id: string } }>('orchestration.runCreate', {
      objective: 'A queued launch starts once',
      from: lead
    })
    const task = await client.call<{ task: { id: string } }>('orchestration.taskCreate', {
      spec: `Work on ${TICKET}`,
      taskTitle: TICKET,
      run: run.result.run.id,
      callerTerminalHandle: lead
    })
    const taskId = task.result.task.id
    // What game launch records before a queued start, with no worktree yet.
    await client.call('game.memberRecord', {
      terminalHandle: lead,
      member: {
        ticket: TICKET,
        name: NAME,
        runId: run.result.run.id,
        taskId,
        agent: 'codex',
        lastState: 'launching'
      }
    })
    const started = await client.call<{ state: string }>('orchestration.workerStart', {
      task: taskId,
      from: lead,
      worktree: 'new-child',
      name: TICKET.toLowerCase(),
      displayName: NAME,
      agent: 'codex',
      setupAdmission: 'queue',
      timeoutMs: 20_000
    })
    expect(started.result).toMatchObject({ state: 'queued' })
    const gameState = async (): Promise<OrchestratorGameState> =>
      (
        await client.call<OrchestratorGameState>('game.state', {
          worktreeId,
          terminalHandle: lead,
          paneKey: pane.paneKey
        })
      ).result

    // A queued or paused launch is a row in the left Team view; the lead Home's Team now lists only
    // members at work (ORCA-1652).
    const panel = await openLeadHome(orcaPage, { timeout: 90_000 })
    const cards = homeMembers(orcaPage)
    const teamRows = orcaPage.locator('[data-team-sidebar] [data-team-sidebar-agent]')
    const teamRow = (key: string) =>
      orcaPage.locator(`[data-team-sidebar] [data-team-sidebar-agent="${key}"]`)
    await expect(teamRow(`queued:${TICKET}`)).toBeVisible({ timeout: 90_000 })

    // The slot frees: the queued start runs, and its agent reports from its own pane.
    await client.call('game.stopSwitch', { terminalHandle: lead, set: false })
    let member: { handle: string; paneKey: string; worktreeId: string } | null = null
    await expect
      .poll(
        async () => {
          const { result } = await client.call<{ workers: Worker[] }>(
            'orchestration.workerList',
            {}
          )
          const handle = result.workers.find((one) => one.taskId === taskId)?.agentTerminalHandle
          if (!handle) {
            return false
          }
          const shown = await client.call<{
            terminal: { tabId: string; leafId: string; worktreeId: string }
          }>('terminal.show', { terminal: handle })
          const { tabId, leafId, worktreeId: memberWorktree } = shown.result.terminal
          member = { handle, paneKey: `${tabId}:${leafId}`, worktreeId: memberWorktree }
          return Boolean(tabId && leafId)
        },
        { timeout: 90_000, message: 'the queued start never got a terminal' }
      )
      .toBe(true)
    const running = member!
    // Why again: a member's new terminal may take the active workspace, which lets the lead Home go.
    await openLeadHome(orcaPage)
    // CI's order: the panel draws the record paused before the agent's first hook (ORCA-1172 run 46335337256).
    await expect(teamRow(`paused:${TICKET}`)).toBeVisible({ timeout: 60_000 })
    await expect
      .poll(
        async () => {
          await emitCodexHookStatus(hooks, {
            paneKey: running.paneKey,
            worktreeId: running.worktreeId,
            state: 'working',
            prompt: `Work on ${TICKET}`
          })
          const state = await gameState()
          return {
            live: state.agents.filter((one) => one.isMember && one.paneKey === running.paneKey)
              .length,
            queued: state.queuedMembers ?? [],
            paused: (state.pausedMembers ?? []).map((one) => one.ticket)
          }
        },
        { timeout: 60_000 }
      )
      .toEqual({ live: 1, queued: [], paused: [] })
    // Why 30 s: the panel rereads game.state every 20 s, so it may still draw the pre-hook paused card.
    await expect(panel.locator(`[data-agent-home-member="${running.paneKey}"]`)).toBeVisible({
      timeout: 30_000
    })
    await expect(cards).toHaveCount(1)
    await panel.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath('started-one-card.png')
    })

    // Its terminal closes: the saved record reads paused, and its card is the only one left.
    await client.call('terminal.close', { terminal: running.handle })
    await openLeadHome(orcaPage)
    const paused = teamRow(`paused:${TICKET}`)
    await expect(paused).toBeVisible({ timeout: 60_000 })
    // Why 30 s: right after the close game.state still lists it working, until the next 20 s reread.
    await expect(teamRows.filter({ hasText: TICKET })).toHaveCount(1, { timeout: 30_000 })
    // The card's Remove is the member Home's Stop and remove, which asks in a popover.
    await paused.click()
    await expect(panel).toHaveAttribute('data-agent-home-role', 'member')
    const remove = panel.locator('[data-agent-home-header] [data-team-member-stop]')
    await expect(remove).toHaveAttribute('aria-label', 'Stop and remove')
    await remove.click()
    const confirm = orcaPage
      .getByRole('dialog')
      .filter({ has: orcaPage.locator('[data-team-member-stop-confirm]') })
    await expect(confirm).toContainText('Orca forgets its saved record')
    // Why read once: the window caps the panel, and the max is what that cap leaves.
    const defaultWidth = await orcaPage.evaluate(() => window.__store!.getState().rightSidebarWidth)
    for (const [label, width] of [
      ['min', 220],
      ['default', defaultWidth],
      ['max', 4000]
    ] as const) {
      await orcaPage.evaluate((w) => window.__store!.getState().setRightSidebarWidth(w), width)
      await expect(confirm.getByRole('button', { name: 'Remove' })).toBeVisible()
      const fit = await confirm.evaluate((node) => {
        // Why the sidebar: the popover is portaled, and it must open whole inside the panel.
        const cardBox = document.querySelector('[data-right-sidebar-root]')!.getBoundingClientRect()
        const buttons = [...node.querySelectorAll('button')].map((one) =>
          one.getBoundingClientRect()
        )
        return {
          overflow: node.scrollWidth - node.clientWidth,
          inside: buttons.every(
            (one) => one.left >= cardBox.left && one.right <= cardBox.right + 0.5
          )
        }
      })
      expect(fit.overflow, `${label}: the confirmation scrolls sideways`).toBeLessThanOrEqual(0)
      expect(fit.inside, `${label}: a button sits outside the card`).toBe(true)
      await orcaPage.mouse.move(0, 0)
      await panel.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath(`paused-remove-confirm-${label}.png`)
      })
    }
    await orcaPage.evaluate((w) => window.__store!.getState().setRightSidebarWidth(w), defaultWidth)
    await confirm.getByRole('button', { name: 'Remove' }).click()
    await expect
      .poll(() => leadAgent.readStdin(), { timeout: 30_000 })
      .toContain(`orca game resume-members ${TICKET} --discard`)

    // What the lead's turn runs: the record goes, and no card is left.
    await client.call('game.memberDiscard', {
      terminalHandle: lead,
      tickets: [TICKET]
    })
    // Why the lead Home: the removed member's own Home now reads gone, which has no rows either.
    await openLeadHome(orcaPage)
    await expect(panel.locator('[data-agent-home-section="now"]')).toBeVisible()
    await expect(cards).toHaveCount(0, { timeout: 30_000 })
  } finally {
    leadAgent.dispose()
    memberAgent.dispose()
  }
})
