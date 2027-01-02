/**
 * ORCA-1839: a ticket two members hold shows on the old member's Home, which names the live one and points at
 * Stop and remove. The capture covers the panel's min, default and max widths, where the line must wrap, never cut.
 */
import type { ElectronApplication } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { openLeadHome, openMemberHome } from './helpers/agent-home'
import { emitCodexHookStatus, readHookEndpoint } from './helpers/agent-hook-endpoint'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'
import { RuntimeClient } from '../../src/cli/runtime-client'

type RuntimeCall = (event: unknown, args: { method: string }) => Promise<unknown>

const HOUR = 3_600_000

const OLD = {
  paneKey: 'remote:ctx_e2e1839old',
  displayName: 'E2E-1839 checkout',
  agentType: 'claude',
  state: 'idle',
  toolName: null,
  isLeader: false,
  isMember: true,
  hookAt: Date.now() - 261 * HOUR,
  remote: { host: 'first host', environmentId: 'env_a', stateKnown: true, asleep: true }
}

const LIVE = {
  paneKey: 'remote:ctx_e2e1839live',
  displayName: 'E2E-1839 checkout',
  agentType: 'claude',
  state: 'working',
  toolName: null,
  isLeader: false,
  isMember: true,
  hookAt: Date.now() - 60_000,
  remote: { host: 'second host', environmentId: 'env_b', stateKnown: true }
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

test('a ticket held by two members is named on the card of the older member, at every panel width', async ({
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
  await withRemoteMembers(electronApp, [OLD, LIVE])

  await openLeadHome(orcaPage, { timeout: 60_000 })
  const card = await openMemberHome(orcaPage, { paneKey: OLD.paneKey }, { timeout: 60_000 })
  const defaultWidth = await orcaPage.evaluate(() => window.__store!.getState().rightSidebarWidth)
  for (const [label, width] of [
    ['min', 220],
    ['default', defaultWidth],
    ['max', 4000]
  ] as const) {
    await orcaPage.evaluate((w) => window.__store!.getState().setRightSidebarWidth(w), width)
    const header = card.locator('[data-agent-home-header]')
    await expect(header).toContainText('Ticket also held by')
    await expect(header).toContainText(
      'on second host, the live one: Stop and remove frees this one'
    )
    const overflow = await header.evaluate((node) => node.scrollWidth - node.clientWidth)
    expect(overflow, `${label}: the line scrolls sideways`).toBeLessThanOrEqual(0)
    await card.screenshot({
      animations: 'disabled',
      path: testInfo.outputPath(`member-same-ticket-${label}.png`)
    })
  }
  await expect(card.locator('[data-agent-home-header] [data-team-member-stop]')).toBeVisible()
})
