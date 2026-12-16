/**
 * ORCA-1728: when the account's model lists reasoning efforts, the Codex chat's picker shows them
 * on the effort slider, and the level picked there is the effort the next turn/start carries.
 * Upstream's fake lists none, so a proxy adds Low, Medium and High to its model/list reply.
 */

import { test, expect } from './helpers/orca-app'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'
import {
  installFakeCodex,
  openCodexChat,
  waitForFakeCodexReport,
  readFakeCodexTurns,
  sendInCodexChat
} from './helpers/codex-chat-fake'

const fake = installFakeCodex({ efforts: true })
test.use({ launchEnv: fake.env })

test('the effort picked in a Codex chat is the effort its next turn runs with', async ({
  orcaPage
}, testInfo) => {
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

  // The first turn opens the thread, which loads the account's model list.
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

  await orcaPage
    .getByRole('button', { name: /Lane model/ })
    .first()
    .click()
  const slider = orcaPage.getByRole('slider', { name: /effort/i })
  await expect(slider).toBeVisible({ timeout: 10_000 })
  await expect(slider).toHaveAttribute('aria-valuemax', '2')
  // Why wait: the picker fades in, and a capture mid-fade reads as disabled.
  await orcaPage.waitForTimeout(500)
  await orcaPage.screenshot({ path: testInfo.outputPath('01-efforts-listed-light.png') })
  await writeSettings(orcaPage, { theme: 'dark' })
  await orcaPage.waitForTimeout(300)
  await orcaPage.screenshot({ path: testInfo.outputPath('01-efforts-listed-dark.png') })
  await writeSettings(orcaPage, { theme: 'light' })

  await slider.focus()
  for (let step = 0; step < 3; step += 1) {
    if ((await slider.getAttribute('aria-valuenow')) === '2') {
      break
    }
    await orcaPage.keyboard.press('ArrowRight')
    await orcaPage.waitForTimeout(300)
  }
  await expect(slider).toHaveAttribute('aria-valuenow', '2')
  await expect(slider).toHaveAttribute('aria-valuetext', /high/i)
  await orcaPage.screenshot({ path: testInfo.outputPath('02-high-picked-light.png') })
  await orcaPage.keyboard.press('Escape')

  await sendInCodexChat(orcaPage, 'Again, with more thought.')
  await expect.poll(() => readFakeCodexTurns(fake).length, { timeout: 30_000 }).toBe(2)
  expect(readFakeCodexTurns(fake)[1]).toEqual(expect.objectContaining({ effort: 'high' }))
  expect((await waitForFakeCodexReport(fake)).methods).toContain('model/list')
})
