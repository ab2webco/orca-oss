import { test, expect } from './helpers/orca-app'
import { openLeadHome } from './helpers/agent-home'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { createStdinLoggingAgent } from './helpers/game-member-stdin-agent'
import { waitForRuntimeWorktree } from './helpers/game-cycle-contract'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import { RuntimeClient } from '../../src/cli/runtime-client'
import type { OrchestratorGameState } from '../../src/shared/orchestrator-game-state'

const TICKET = 'ORCA-6'
const STOP_HOLD = "the project's STOP"

// A queued launch said nothing of why it waited and had no way out (ORCA-1480).
test('a queued launch card names what holds it and cancels it, so it never starts', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(240_000)
  const agent = createStdinLoggingAgent()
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
    await writeSettings(orcaPage, { uiLanguage: 'en' })
    // Why the logging agent: the card's Cancel launch must reach the lead's process.
    await client.call('terminal.send', { terminal: lead, text: agent.command, enter: true })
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
    await emitCodexHookStatus(await readHookEndpoint(electronApp), {
      paneKey: pane.paneKey,
      worktreeId,
      state: 'done',
      lastAssistantMessage: 'Ok'
    })
    await waitForRuntimeWorktree(client, worktreeId)

    // Why a STOP: it holds a real start in the setup queue with no setup to stand in for (ORCA-1484).
    await client.call('game.stopSwitch', { terminalHandle: lead, set: true })
    const run = await client.call<{ run: { id: string } }>('orchestration.runCreate', {
      objective: 'Cancel a queued launch',
      from: lead
    })
    const task = await client.call<{ task: { id: string } }>('orchestration.taskCreate', {
      spec: `Work on ${TICKET}`,
      taskTitle: TICKET,
      run: run.result.run.id,
      callerTerminalHandle: lead
    })
    const taskId = task.result.task.id
    await client.call('game.memberRecord', {
      terminalHandle: lead,
      member: {
        ticket: TICKET,
        name: `Ginebra · ${TICKET}`,
        runId: run.result.run.id,
        taskId,
        agent: 'codex',
        lastState: 'launching'
      }
    })
    const started = await client.call<{ state: string; setupQueue?: { waitingOn: string } }>(
      'orchestration.workerStart',
      {
        task: taskId,
        from: lead,
        worktree: 'new-child',
        name: TICKET.toLowerCase(),
        displayName: `Ginebra · ${TICKET}`,
        agent: 'codex',
        setupAdmission: 'queue',
        timeoutMs: 20_000
      }
    )
    expect(started.result).toMatchObject({ state: 'queued', setupQueue: { waitingOn: STOP_HOLD } })
    const gameState = async (): Promise<OrchestratorGameState> =>
      (
        await client.call<OrchestratorGameState>('game.state', {
          worktreeId,
          terminalHandle: lead,
          paneKey: pane.paneKey
        })
      ).result
    await expect
      .poll(async () => (await gameState()).queuedMembers ?? [], { timeout: 30_000 })
      .toEqual([{ ticket: TICKET, name: `Ginebra · ${TICKET}`, position: 1, waitingOn: STOP_HOLD }])

    // The queued card is a lead Home member row; its Cancel launch is on the member's Home (ORCA-1652).
    const home = await openLeadHome(orcaPage, { timeout: 90_000 })
    const row = home.locator(`[data-agent-home-member="queued:${TICKET}"]`)
    await expect(row).toContainText(`Queued #1 · waiting on ${STOP_HOLD}`, { timeout: 90_000 })
    await row.click()
    const card = home
    const panel = card
    await expect(card).toHaveAttribute('data-agent-home-role', 'member')
    await expect(card.locator('[data-agent-home-header]')).toContainText(
      `Queued #1 · waiting on ${STOP_HOLD}`
    )
    const cancel = card.locator('[data-team-cancel-launch]')
    // Why read once: the window caps the panel, and the max is what that cap leaves.
    const defaultWidth = await orcaPage.evaluate(() => window.__store!.getState().rightSidebarWidth)
    for (const [label, width] of [
      ['min', 220],
      ['default', defaultWidth],
      ['max', 4000]
    ] as const) {
      await orcaPage.evaluate((w) => window.__store!.getState().setRightSidebarWidth(w), width)
      await expect(cancel).toBeVisible()
      const fit = await cancel.evaluate((node) => {
        const box = node.getBoundingClientRect()
        const cardBox = node.closest('[data-agent-home]')!.getBoundingClientRect()
        return {
          inside: box.left >= cardBox.left && box.right <= cardBox.right + 0.5,
          overflow: node.scrollWidth - node.clientWidth
        }
      })
      expect(fit.inside, `${label}: Cancel launch sits outside the card`).toBe(true)
      expect(fit.overflow, `${label}: Cancel launch cuts its label`).toBeLessThanOrEqual(0)
      // Why: the reason is the point of the line, so no width may cut it (the 220 capture once did).
      const reason = card.getByText(`Queued #1 · waiting on ${STOP_HOLD}`, { exact: true })
      const cut = await reason.evaluate(
        (node) => node.scrollWidth > node.clientWidth || node.scrollHeight > node.clientHeight
      )
      expect(cut, `${label}: the queued reason is cut`).toBe(false)
      await orcaPage.mouse.move(0, 0)
      await panel.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath(`queued-card-${label}.png`)
      })
    }
    await orcaPage.evaluate((w) => window.__store!.getState().setRightSidebarWidth(w), defaultWidth)

    await cancel.click()
    const confirm = card.locator('[data-team-cancel-launch-confirm]')
    await expect(confirm).toContainText('Cancel the launch of')
    await panel.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath('queued-card-confirm.png')
    })
    await confirm.getByRole('button', { name: 'Cancel launch' }).click()
    await expect
      .poll(() => agent.readStdin(), { timeout: 30_000 })
      .toContain(`orca game cancel-launch ${TICKET}`)

    // What the lead's turn runs; then the cleared STOP wakes the queue, which must not start it.
    const cancelled = await client.call<{ ticket: string; waitedOn: string }>('game.launchCancel', {
      terminalHandle: lead,
      key: TICKET
    })
    expect(cancelled.result).toMatchObject({ ticket: TICKET, waitedOn: STOP_HOLD })
    await client.call('game.stopSwitch', { terminalHandle: lead, set: false })
    // The card is gone: its Home says so and no row on the left or the lead Home holds it.
    await expect(card).toHaveAttribute('data-agent-home-state', 'gone', { timeout: 30_000 })
    await expect(orcaPage.locator(`[data-team-sidebar-agent="queued:${TICKET}"]`)).toHaveCount(0)
    await openLeadHome(orcaPage)
    await expect(row).toHaveCount(0)
    const tasks = await client.call<{ tasks: { id: string; status: string }[] }>(
      'orchestration.taskList',
      { run: run.result.run.id }
    )
    expect(tasks.result.tasks.find((one) => one.id === taskId)?.status).toBe('failed')
    expect((await gameState()).queuedMembers ?? []).toEqual([])
    const worktrees = await client.call<{ worktrees: { id: string; branch?: string }[] }>(
      'worktree.list',
      {}
    )
    expect(
      worktrees.result.worktrees.filter((one) => one.id.toLowerCase().includes('orca-6')),
      'the cancelled launch created its worktree after the STOP cleared'
    ).toEqual([])
  } finally {
    agent.dispose()
  }
})
