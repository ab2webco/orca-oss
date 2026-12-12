/**
 * ORCA-1687 (PR A2): under the chat composer a muted footer reads machine · folder · ctx % ·
 * quota. The pane's own process reports the last two through its status line, so the spec posts
 * the same request the managed status line script sends, from inside the PTY.
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import type { Page } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { ensureTerminalVisible, waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import {
  execInTerminal,
  waitForActivePaneHookDescriptor,
  waitForActivePanePtyId,
  waitForActiveTerminalManager
} from './helpers/terminal'
import { writeSettings } from './helpers/settings-write'

// Why from inside the PTY: only its env carries the hook port, token and pane key of this pane.
const REPORTER = `
const env = process.env
const percent = Number(process.argv[2])
const payload = JSON.stringify({
  model: { id: 'claude-opus-5-5', display_name: 'Opus 5.5' },
  context_window: { used_percentage: percent },
  rate_limits: {
    five_hour: { used_percentage: 42, resets_at: 4102444800 },
    seven_day: { used_percentage: 9.6, resets_at: 4102444800 }
  }
})
fetch('http://127.0.0.1:' + env.ORCA_AGENT_HOOK_PORT + '/statusline/claude', {
  method: 'POST',
  headers: {
    'Content-Type': 'application/x-www-form-urlencoded',
    'X-Orca-Agent-Hook-Token': env.ORCA_AGENT_HOOK_TOKEN
  },
  body: new URLSearchParams({
    paneKey: env.ORCA_PANE_KEY,
    configDir: env.CLAUDE_CONFIG_DIR || '',
    env: env.ORCA_AGENT_HOOK_ENV || '',
    version: env.ORCA_AGENT_HOOK_VERSION || '',
    payload
  })
}).catch(() => {})
`

async function showChat(page: Page, args: { worktreeId: string; tabId: string }): Promise<void> {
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

test.describe('Chat composer footer (ORCA-1687)', () => {
  test('shows machine and folder at once, then the pane’s live context and quota', async ({
    orcaPage
  }) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'orca-e2e-statusline-'))
    const script = path.join(dir, 'report.js')
    writeFileSync(script, REPORTER)
    try {
      await waitForSessionReady(orcaPage)
      const worktreeId = await waitForActiveWorktree(orcaPage)
      await ensureTerminalVisible(orcaPage)
      await waitForActiveTerminalManager(orcaPage, 30_000)
      await writeSettings(orcaPage, { experimentalNativeChat: true })
      const descriptor = await waitForActivePaneHookDescriptor(orcaPage)
      const tabId = descriptor.paneKey.split(':')[0]
      const ptyId = await waitForActivePanePtyId(orcaPage)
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
        'native-chat-composer-footer'
      )
      mkdirSync(screenshotDir, { recursive: true })

      await showChat(orcaPage, { worktreeId, tabId })
      await expect(orcaPage.locator('[data-native-chat-root="true"]:visible')).toHaveCount(1, {
        timeout: 15_000
      })
      const footer = orcaPage.locator('[data-native-chat-composer-footer]:visible')
      await expect(footer).toContainText('This computer', { timeout: 15_000 })
      await expect(footer).not.toContainText('ctx')
      await orcaPage.screenshot({ path: path.join(screenshotDir, '01-machine-and-folder.png') })

      await execInTerminal(orcaPage, ptyId, `node ${JSON.stringify(script)} 35`)
      await expect(footer).toContainText('ctx 35%', { timeout: 15_000 })
      await expect(footer).toContainText('5h 42% / 7d 10%')
      // C3: the composer's model pill names the model the pane reported, not a generic "Model".
      const chat = orcaPage.locator('[data-native-chat-root="true"]:visible')
      await expect(chat.getByText('Opus 5.5', { exact: true })).toBeVisible({ timeout: 15_000 })
      await orcaPage.screenshot({ path: path.join(screenshotDir, '02-live-context.png') })

      await execInTerminal(orcaPage, ptyId, `node ${JSON.stringify(script)} 61`)
      await expect(footer).toContainText('ctx 61%', { timeout: 15_000 })
      await orcaPage.screenshot({ path: path.join(screenshotDir, '03-context-updated.png') })
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
