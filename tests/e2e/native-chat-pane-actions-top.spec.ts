/**
 * ORCA-1687 (PR A1): while a pane shows chat, its action cluster (new chat, agents, terminal,
 * layout) sits on the pane's top edge instead of under the composer; the terminal view keeps the
 * user's position.
 */

import { mkdirSync } from 'node:fs'
import path from 'node:path'
import type { Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { waitForActivePaneHookDescriptor, waitForActiveTerminalManager } from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'

async function toggleView(page: Page, args: { worktreeId: string; tabId: string }): Promise<void> {
  await page.evaluate(({ worktreeId, tabId }) => {
    const state = window.__store!.getState()
    const unified = (state.unifiedTabsByWorktree[worktreeId] ?? []).find(
      (one) => one.contentType === 'terminal' && one.entityId === tabId
    )
    if (!unified) {
      throw new Error('unified terminal tab not found')
    }
    state.toggleTabViewMode(unified.id)
  }, args)
}

test.describe('Pane actions in chat view (ORCA-1687)', () => {
  test('the action cluster moves to the top edge while chat shows, and back with the terminal', async ({
    orcaPage
  }) => {
    await waitForSessionReady(orcaPage)
    const worktreeId = await waitForActiveWorktree(orcaPage)
    await ensureTerminalVisible(orcaPage)
    await waitForActiveTerminalManager(orcaPage, 30_000)
    await writeSettings(orcaPage, { experimentalNativeChat: true })
    const descriptor = await waitForActivePaneHookDescriptor(orcaPage)
    const tabId = descriptor.paneKey.split(':')[0]
    await orcaPage.evaluate(
      ({ paneKey, worktreeId }) => {
        window.__store
          ?.getState()
          .setAgentStatus(
            paneKey,
            { state: 'done', prompt: '', agentType: 'claude' },
            'Claude',
            undefined,
            { worktreeId }
          )
      },
      { paneKey: descriptor.paneKey, worktreeId }
    )
    const screenshotDir = path.join(
      process.cwd(),
      'validation-screenshots',
      'native-chat-pane-actions-top'
    )
    mkdirSync(screenshotDir, { recursive: true })
    const bar = orcaPage.locator('.pane-title-bar[data-active-pane]')

    await expect(bar).toHaveAttribute('data-actions-edge', 'bottom', { timeout: 15_000 })
    await toggleView(orcaPage, { worktreeId, tabId })
    await expect(orcaPage.locator('[data-native-chat-root="true"]:visible')).toHaveCount(1, {
      timeout: 15_000
    })
    await expect(bar).toHaveAttribute('data-actions-edge', 'top')
    await expect(bar.getByRole('button', { name: 'Show terminal' })).toHaveCount(1)
    await orcaPage.screenshot({ path: path.join(screenshotDir, '01-chat-actions-top.png') })

    await toggleView(orcaPage, { worktreeId, tabId })
    await expect(bar).toHaveAttribute('data-actions-edge', 'bottom')
    await orcaPage.screenshot({ path: path.join(screenshotDir, '02-terminal-actions-bottom.png') })
  })
})
