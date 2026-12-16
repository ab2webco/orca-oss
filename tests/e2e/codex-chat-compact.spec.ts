/**
 * ORCA-1728: `/compact` in a Codex chat runs Codex's compaction (thread/compact/start) and the chat
 * shows it settle, as upstream's Codex chat does. The proxy answers the compaction as Codex would.
 */

import { test, expect } from './helpers/orca-app'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'
import { installFakeCodex, openCodexChat, sendInCodexChat } from './helpers/codex-chat-fake'

const fake = installFakeCodex({ efforts: true })
test.use({ launchEnv: fake.env })

test('/compact in a Codex chat compacts the thread', async ({ orcaPage }, testInfo) => {
  test.setTimeout(180_000)
  await waitForSessionReady(orcaPage)
  await waitForActiveWorktree(orcaPage)
  await writeSettings(orcaPage, {
    agentDefaultSurface: 'chat',
    experimentalNativeChat: true,
    theme: 'light'
  })
  await openCodexChat(orcaPage)
  await expect(orcaPage.getByText('Start a chat with Codex')).toBeVisible({ timeout: 20_000 })

  // A thread must exist before there is anything to compact.
  await sendInCodexChat(orcaPage, 'Where am I?')
  await expect(orcaPage.getByText('Guest codex reply.')).toBeVisible({ timeout: 30_000 })
  await orcaPage
    .getByRole('button', { name: /^Deny$/ })
    .first()
    .click()
  await orcaPage.getByRole('button', { name: 'Stop the agent' }).click()
  await expect(orcaPage.getByRole('button', { name: 'Stop the agent' })).toBeHidden({
    timeout: 15_000
  })

  await orcaPage.getByRole('textbox', { name: /^Ask anything/ }).click()
  await orcaPage.keyboard.type('/comp')
  await orcaPage.waitForTimeout(400)
  await orcaPage.screenshot({ path: testInfo.outputPath('01-slash-menu.png') })
  await orcaPage.keyboard.press('Escape')
  // The composer is a rich editor: fill('') can leave its state holding '/comp', so clear by keys.
  const composer = orcaPage.getByRole('textbox', { name: /^Ask anything/ })
  await composer.click()
  await orcaPage.keyboard.press('ControlOrMeta+a')
  await orcaPage.keyboard.press('Backspace')
  await expect(composer).toHaveText('')
  await sendInCodexChat(orcaPage, '/compact')

  await expect(orcaPage.getByText('Context compacted').first()).toBeVisible({ timeout: 30_000 })
  await expect(orcaPage.getByRole('button', { name: 'Stop the agent' })).toBeHidden({
    timeout: 15_000
  })
  await orcaPage.screenshot({ path: testInfo.outputPath('02-compacted.png') })
})
