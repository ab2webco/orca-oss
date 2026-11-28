/**
 * ORCA-1487: a member its account limit stopped offers Move on its card, which has the lead run
 * `orca game move` on that ticket. Captured at the panel's min, default and max widths.
 */
import type { ElectronApplication } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import { RuntimeClient } from '../../src/cli/runtime-client'

type RuntimeCall = (event: unknown, args: { method: string }) => Promise<unknown>

// Why a reachable remote member with a limit: the card reads `limited` from the host's own word.
const LIMITED = {
  paneKey: 'remote:ctx_e2e1487',
  displayName: 'E2E-1487 Limited',
  agentType: 'claude',
  state: 'idle',
  toolName: null,
  isLeader: false,
  isMember: true,
  limit: { resetsAt: null },
  workItem: {
    provider: 'plane',
    identifier: 'E2E-1487',
    title: 'A limited account recovers',
    url: 'https://example.com/E2E-1487',
    status: 'In Progress',
    statusGroup: 'started'
  },
  remote: { host: 'koombea', environmentId: 'env_k', stateKnown: true, gone: false }
}

/** Adds remote members to the panel's game.state, as a paired host would report them. */
async function withRemoteMembers(app: ElectronApplication, members: unknown[]): Promise<void> {
  await app.evaluate(({ ipcMain }, extra) => {
    const handlers = (ipcMain as unknown as { _invokeHandlers: Map<string, RuntimeCall> })
      ._invokeHandlers
    const real = handlers.get('runtime:call')!
    ipcMain.removeHandler('runtime:call')
    ipcMain.handle('runtime:call', async (event, args: { method: string }) => {
      const response = (await real(event, args)) as { result?: { agents?: unknown[] } }
      if (args.method === 'game.state' && response?.result?.agents) {
        response.result.agents = [...response.result.agents, ...extra]
      }
      return response
    })
  }, members)
}

test('a member its account stopped offers Move on its card at every panel width', async ({
  electronApp,
  orcaPage
}, testInfo) => {
  test.setTimeout(240_000)
  await waitForSessionReady(orcaPage)
  const worktreeId = await waitForActiveWorktree(orcaPage)
  await ensureTerminalVisible(orcaPage)
  await waitForActivePanePtyId(orcaPage)
  const pane = await waitForActivePaneHookDescriptor(orcaPage)
  await writeSettings(orcaPage, { uiLanguage: 'en', theme: 'dark' })
  const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'))
  const client = new RuntimeClient(userDataDir, 30_000, null, null)
  const lead = (
    await client.call<{ terminal: { handle: string } }>('terminal.resolvePane', {
      paneKey: pane.paneKey
    })
  ).result.terminal.handle
  // Why a foreground process and a hook: a lead pane back at its shell is not a live lead.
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
  await emitCodexHookStatus(await readHookEndpoint(electronApp), {
    paneKey: pane.paneKey,
    worktreeId,
    state: 'working',
    prompt: 'Lead the team'
  })
  await withRemoteMembers(electronApp, [LIMITED])

  await orcaPage.evaluate(() => {
    const state = window.__store!.getState()
    state.setRightSidebarOpen(true)
    state.setRightSidebarTab('team')
  })
  const panel = orcaPage.getByTestId('team-panel')
  const card = panel.locator('[data-team-card="member"]').filter({ hasText: 'E2E-1487' })
  await expect(card).toBeVisible({ timeout: 60_000 })
  const move = card.locator('[data-team-move]')
  await expect(move).toHaveText('Move to another account')

  // Why read once: the window caps the panel, and the max is what that cap leaves.
  const defaultWidth = await orcaPage.evaluate(() => window.__store!.getState().rightSidebarWidth)
  for (const expanded of [false, true]) {
    if (expanded) {
      await card.locator('button[aria-expanded]').click()
      await expect(card.locator('[data-team-card-detail] [data-team-move]')).toBeVisible()
    }
    for (const [label, width] of [
      ['min', 220],
      ['default', defaultWidth],
      ['max', 4000]
    ] as const) {
      await orcaPage.evaluate((w) => window.__store!.getState().setRightSidebarWidth(w), width)
      await expect(move).toBeVisible()
      const fit = await move.evaluate((node) => {
        const box = node.getBoundingClientRect()
        const cardBox = node.closest('[data-team-card]')!.getBoundingClientRect()
        return {
          inside: box.left >= cardBox.left && box.right <= cardBox.right + 0.5,
          overflow: node.scrollWidth - node.clientWidth
        }
      })
      const where = `${expanded ? 'open' : 'closed'} ${label}`
      expect(fit.inside, `${where}: Move sits outside the card`).toBe(true)
      expect(fit.overflow, `${where}: Move cuts its label`).toBeLessThanOrEqual(0)
      await panel.screenshot({
        animations: 'disabled',
        path: testInfo.outputPath(`member-move-${expanded ? 'open' : 'closed'}-${label}.png`)
      })
    }
  }

  await move.click()
  await expect(orcaPage.getByText('Sent to the lead: Move to another account')).toBeVisible()
})
