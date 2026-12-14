import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import {
  execInTerminal,
  waitForActivePaneHookDescriptor,
  waitForActivePanePtyId,
  waitForActiveTerminalManager,
  waitForTerminalOutput
} from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'

const FAKE_CODEX = path.join(__dirname, 'fixtures/codex-hooks-review/fake-codex-hooks-review.js')

// Why: Codex runs no hook before its first prompt, so this status can only come from Orca reading the screen.
async function waitForBlockedStatus(page: Page, paneKey: string): Promise<void> {
  await expect
    .poll(
      () =>
        page.evaluate((paneKey) => {
          const entry = window.__store?.getState().agentStatusByPaneKey.get(paneKey)
          return entry ? `${entry.state}:${entry.agentType}:${entry.toolName}` : null
        }, paneKey),
      { timeout: 15_000 }
    )
    .toBe('blocked:codex:Hooks need review')
}

async function toggleTerminalTabToChatView(
  page: Page,
  args: { tabId: string; worktreeId: string }
): Promise<void> {
  await page.evaluate(({ tabId, worktreeId }) => {
    const state = window.__store?.getState()
    const unifiedTab = (state?.unifiedTabsByWorktree[worktreeId] ?? []).find(
      (tab) => tab.contentType === 'terminal' && tab.entityId === tabId
    )
    if (!state || !unifiedTab) {
      throw new Error('Unified terminal tab not found for chat toggle')
    }
    state.toggleTabViewMode(unifiedTab.id)
  }, args)
}

// Why (ORCA-1734): a Codex member stopped on "Hooks need review" showed an empty chat view, and
// nobody could answer it. The pane here prints the bytes Codex 0.177.4 printed for that dialog.
test.describe('Chat view card for Codex "Hooks need review" (ORCA-1734)', () => {
  test('shows the dialog as a card and answers it with the keys Codex reads', async ({
    orcaPage
  }, testInfo) => {
    await waitForSessionReady(orcaPage)
    await waitForActiveWorktree(orcaPage)
    await ensureTerminalVisible(orcaPage)
    await waitForActiveTerminalManager(orcaPage, 30_000)
    const descriptor = await waitForActivePaneHookDescriptor(orcaPage)
    const [tabId] = descriptor.paneKey.split(':')
    const ptyId = await waitForActivePanePtyId(orcaPage)
    const scratchDir = mkdtempSync(path.join(os.tmpdir(), 'orca-e2e-codex-hooks-'))
    const keyLog = path.join(scratchDir, 'keys.log')

    try {
      await execInTerminal(orcaPage, ptyId, `node "${FAKE_CODEX}" "${keyLog}"`)
      await waitForTerminalOutput(orcaPage, 'enter confirm', 20_000)
      await writeSettings(orcaPage, { experimentalNativeChat: true })
      await waitForBlockedStatus(orcaPage, descriptor.paneKey)
      await toggleTerminalTabToChatView(orcaPage, { tabId, worktreeId: descriptor.worktreeId })

      const chatRoot = orcaPage.locator('[data-native-chat-root="true"]')
      const card = chatRoot.getByTestId('native-chat-tui-dialog')
      await expect(card).toBeVisible({ timeout: 15_000 })
      await expect(card.getByText('Hooks need review')).toBeVisible()
      await expect(card.getByRole('button', { name: 'Trust all and continue' })).toBeVisible()
      await expect(card.getByRole('button', { name: 'Review in terminal' })).toBeVisible()
      await orcaPage.screenshot({ path: testInfo.outputPath('01-hooks-review-card.png') })

      await card
        .getByRole('button', { name: "Continue without trusting (hooks won't run)" })
        .click()

      await expect
        .poll(() => readFileSync(keyLog, 'utf8'), { timeout: 15_000 })
        .toContain("chose Continue without trusting (hooks won't run)")
      await expect(card).toHaveCount(0, { timeout: 10_000 })
      await orcaPage.screenshot({ path: testInfo.outputPath('02-answered.png') })
    } finally {
      rmSync(scratchDir, { recursive: true, force: true })
    }
  })
})
