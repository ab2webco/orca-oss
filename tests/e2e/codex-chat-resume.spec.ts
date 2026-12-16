/**
 * ORCA-1728: a Codex chat survives a restart. After Orca quits and relaunches, the chat's tab comes
 * back, resumes the same Codex thread on the app-server instead of starting one, and takes a turn.
 */

import { existsSync, readFileSync } from 'node:fs'
import type { ElectronApplication } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { TEST_REPO_PATH_FILE } from './global-setup'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { attachRepoAndOpenTerminal, createRestartSession } from './helpers/orca-restart'
import { writeSettings } from './helpers/settings-write'
import {
  installFakeCodex,
  openCodexChat,
  readFakeCodexReport,
  waitForFakeCodexReport,
  sendInCodexChat
} from './helpers/codex-chat-fake'

test('a Codex chat resumes its thread after Orca restarts', async ({
  flushRendererRecoveryEvidenceQueue
}, testInfo) => {
  void flushRendererRecoveryEvidenceQueue
  test.setTimeout(240_000)
  const repoPath = readFileSync(TEST_REPO_PATH_FILE, 'utf-8').trim()
  if (!repoPath || !existsSync(repoPath)) {
    test.skip(true, 'Global setup did not produce a seeded test repo')
    return
  }
  const fake = installFakeCodex()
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
    await openCodexChat(first.page)
    await expect(first.page.getByText('Start a chat with Codex')).toBeVisible({ timeout: 20_000 })
    await sendInCodexChat(first.page, 'Where am I?')
    await expect(first.page.getByText('Guest codex reply.')).toBeVisible({ timeout: 30_000 })
    await first.page
      .getByRole('button', { name: /^Deny$/ })
      .first()
      .click()
    await first.page.getByRole('button', { name: 'Stop the agent' }).click()
    await expect(first.page.getByRole('button', { name: 'Stop the agent' })).toBeHidden({
      timeout: 15_000
    })
    expect((await waitForFakeCodexReport(fake)).methods).toContain('thread/start')
    await session.close(first.app)
    firstApp = null

    const second = await session.launch()
    secondApp = second.app
    await waitForSessionReady(second.page)
    await waitForActiveWorktree(second.page)
    const chatTab = second.page.getByText('Codex Chat').first()
    await expect(chatTab).toBeVisible({ timeout: 30_000 })
    await chatTab.click()
    // Why poll the report: the relaunched chat reopens Codex's thread when it is shown, before any send.
    await expect
      .poll(() => readFakeCodexReport(fake)?.methods ?? [], { timeout: 30_000 })
      .toContain('thread/resume')
    expect((await waitForFakeCodexReport(fake)).methods).not.toContain('thread/start')
    await expect(second.page.getByRole('textbox', { name: /^Ask anything/ })).toBeVisible({
      timeout: 15_000
    })
    await second.page.screenshot({ path: testInfo.outputPath('01-resumed.png') })

    await sendInCodexChat(second.page, 'And now?')
    await expect(second.page.getByText('Guest codex reply.')).toBeVisible({ timeout: 30_000 })
    expect((await waitForFakeCodexReport(fake)).turnInputs).toEqual([
      [{ type: 'text', text: 'And now?' }]
    ])
    await second.page.screenshot({ path: testInfo.outputPath('02-resumed-turn.png') })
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
