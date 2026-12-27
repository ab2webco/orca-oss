import type { ElectronApplication, Page } from '@stablyai/playwright-test'
import { expect } from './orca-app'
import { emitCodexHookStatus, readHookEndpoint } from './agent-hook-endpoint'
import { ensureTerminalVisible, waitForActiveWorktree } from './store'
import { waitForActivePaneHookDescriptor, waitForActivePanePtyId } from './terminal'
import { RuntimeClient } from '../../../src/cli/runtime-client'

export const QUESTION = 'Ship the Team sidebar to the lab build?'

/**
 * A live lead named Alfred, working, with one open owner question unless `ask` is false: its
 * condition and its status disagree.
 */
export async function startLead(
  app: ElectronApplication,
  page: Page,
  { ask = true }: { ask?: boolean } = {}
): Promise<void> {
  const worktreeId = await waitForActiveWorktree(page)
  await ensureTerminalVisible(page)
  await waitForActivePanePtyId(page)
  const pane = await waitForActivePaneHookDescriptor(page)
  const userDataDir = await app.evaluate(({ app }) => app.getPath('userData'))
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
  await emitCodexHookStatus(await readHookEndpoint(app), {
    paneKey: pane.paneKey,
    worktreeId,
    state: 'working',
    prompt: 'Lead the team'
  })
  if (!ask) {
    return
  }
  await client.call('game.ownerAsk', {
    worktreeId,
    terminalHandle: lead,
    ticket: 'ORCA-1652',
    question: QUESTION,
    options: ['Yes', 'Not yet']
  })
}
