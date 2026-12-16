/**
 * ORCA-1775: a structured Claude chat that came back from a restart, and has not taken a turn
 * since, still continues in a terminal. Its Claude conversation id comes from the chat's saved
 * record, because the restored session learns it only on its next turn.
 */

import { existsSync, readFileSync } from 'node:fs'
import type { ElectronApplication } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { TEST_REPO_PATH_FILE } from './global-setup'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { attachRepoAndOpenTerminal, createRestartSession } from './helpers/orca-restart'
import { writeSettings } from './helpers/settings-write'
import {
  FAKE_CLAUDE_SESSION_ID,
  installFakeClaude,
  readFakeClaudeTerminalLaunches
} from './helpers/claude-chat-fake'

// The label the shared key resolves to in en.json.
const CONTINUE_LABEL = 'Switch to terminal view'

test('a structured Claude chat restored by a restart continues in a terminal before its next turn', async ({
  flushRendererRecoveryEvidenceQueue
}, testInfo) => {
  void flushRendererRecoveryEvidenceQueue
  test.setTimeout(240_000)
  const repoPath = readFileSync(TEST_REPO_PATH_FILE, 'utf-8').trim()
  if (!repoPath || !existsSync(repoPath)) {
    test.skip(true, 'Global setup did not produce a seeded test repo')
    return
  }
  const fake = installFakeClaude()
  const session = createRestartSession(testInfo, fake.env)
  let firstApp: ElectronApplication | null = null
  let secondApp: ElectronApplication | null = null

  try {
    const first = await session.launch()
    firstApp = first.app
    await attachRepoAndOpenTerminal(first.page, repoPath)
    await waitForSessionReady(first.page)
    await waitForActiveWorktree(first.page)
    await writeSettings(first.page, { agentDefaultSurface: 'chat', experimentalNativeChat: true })
    await first.page.getByRole('button', { name: 'New tab' }).first().click({ force: true })
    await first.page
      .getByRole('menuitem', { name: /^Claude(?:\s|$)/i })
      .first()
      .click({ force: true })
    const composer = first.page.getByRole('textbox', { name: /^Ask anything/ })
    await expect(composer).toBeVisible({ timeout: 30_000 })
    await composer.click()
    await first.page.keyboard.type('hello')
    await first.page.keyboard.press('Enter')
    await expect(first.page.getByText('answer:hello')).toBeVisible({ timeout: 30_000 })
    await session.close(first.app)
    firstApp = null

    // Why seed the store: main copies the conversation from Claude's shared transcript store, which
    // the stand-in CLI never writes.
    session.seedClaudeTranscriptStore({
      appUserDataDir: session.userDataDir,
      sessionId: FAKE_CLAUDE_SESSION_ID
    })

    const second = await session.launch()
    secondApp = second.app
    await waitForSessionReady(second.page)
    await waitForActiveWorktree(second.page)
    const chatTab = second.page.getByText('Claude Chat').first()
    await expect(chatTab).toBeVisible({ timeout: 30_000 })
    await chatTab.click()
    const header = second.page.locator('.pane-title-bar[data-chromeless]')
    await expect(header.getByRole('button', { name: CONTINUE_LABEL })).toBeVisible({
      timeout: 20_000
    })
    await second.page.screenshot({ path: testInfo.outputPath('01-restored-chat.png') })
    await header.getByRole('button', { name: CONTINUE_LABEL }).click()

    await expect
      .poll(() => readFakeClaudeTerminalLaunches(fake), { timeout: 30_000 })
      .toContainEqual(expect.stringContaining(`--resume ${FAKE_CLAUDE_SESSION_ID} --fork-session`))
    await second.page.screenshot({ path: testInfo.outputPath('02-restored-chat-forked.png') })
  } finally {
    if (secondApp) {
      await session.close(secondApp)
    }
    if (firstApp) {
      await session.close(firstApp)
    }
    await session.dispose()
  }
})
