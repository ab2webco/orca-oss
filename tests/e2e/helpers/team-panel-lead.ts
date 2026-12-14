import type { ElectronApplication, Page } from '@stablyai/playwright-test'
import { RuntimeClient } from '../../../src/cli/runtime-client'
import { expect } from './orca-app'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './terminal'
import { openLeadHome } from './agent-home'

/** Registers the active pane as a live lead and opens its Home in the right sidebar. */
export async function openLeadHomeWithLead(
  electronApp: ElectronApplication,
  page: Page
): Promise<{ worktreeId: string; repoId: string }> {
  await waitForSessionReady(page)
  const worktreeId = await waitForActiveWorktree(page)
  await ensureTerminalVisible(page)
  await waitForActivePanePtyId(page)
  const pane = await waitForActivePaneHookDescriptor(page)
  const userDataDir = await electronApp.evaluate(({ app }) => app.getPath('userData'))
  const client = new RuntimeClient(userDataDir, 30_000, null, null)
  const lead = (
    await client.call<{ terminal: { handle: string } }>('terminal.resolvePane', {
      paneKey: pane.paneKey
    })
  ).result.terminal.handle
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
  const repoId = await page.evaluate(
    (id) => window.__store!.getState().getKnownWorktreeById(id)?.repoId ?? '',
    worktreeId
  )
  await openLeadHome(page, { timeout: 60_000 })
  return { worktreeId, repoId }
}
