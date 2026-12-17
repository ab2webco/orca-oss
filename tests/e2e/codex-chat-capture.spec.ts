/**
 * ORCA-1728: a Codex tab opens as upstream's chat on our host, streams Codex's reply, shows its
 * approval and stops a turn, driven by upstream's scripted fake `codex app-server`. Captures the
 * chat at the window's narrowest, default and widest sizes, light and dark.
 */

import type { ElectronApplication, Page, TestInfo } from '@stablyai/playwright-test'
import { test, expect } from './helpers/orca-app'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'
import {
  installFakeCodex,
  openCodexChat,
  readFakeCodexReport,
  waitForFakeCodexReport,
  sendInCodexChat
} from './helpers/codex-chat-fake'

const fake = installFakeCodex()
test.use({ launchEnv: fake.env })

type WindowSize = { name: string; width: number; height: number }

async function windowSizes(electronApp: ElectronApplication) {
  const { min, current } = await electronApp.evaluate(({ BrowserWindow }) => {
    const win = BrowserWindow.getAllWindows()[0]!
    const [minWidth, minHeight] = win.getMinimumSize()
    const [width, height] = win.getSize()
    return { min: { width: minWidth, height: minHeight }, current: { width, height } }
  })
  const sizes: WindowSize[] = [
    { name: 'min', width: Math.max(min.width, 800), height: Math.max(min.height, 700) },
    { name: 'default', width: current.width, height: current.height },
    { name: 'max', width: 2400, height: 1400 }
  ]
  return sizes
}

async function setWindowSize(electronApp: ElectronApplication, size: WindowSize): Promise<void> {
  await electronApp.evaluate(({ BrowserWindow }, next) => {
    const win = BrowserWindow.getAllWindows()[0]!
    win.setSize(next.width, next.height)
  }, size)
}

async function captureAllSizes(
  page: Page,
  electronApp: ElectronApplication,
  testInfo: TestInfo,
  step: string
): Promise<void> {
  const sizes = await windowSizes(electronApp)
  const original = sizes.find((size) => size.name === 'default')!
  for (const theme of ['light', 'dark'] as const) {
    await writeSettings(page, { theme })
    for (const size of sizes) {
      await setWindowSize(electronApp, size)
      await page.waitForTimeout(400)
      await page.screenshot({ path: testInfo.outputPath(`${step}-${size.name}-${theme}.png`) })
    }
  }
  await setWindowSize(electronApp, original)
  await writeSettings(page, { theme: 'light' })
}

test.describe.configure({ mode: 'serial' })

test('a Codex tab opens as a chat and runs a turn on the app-server', async ({
  orcaPage,
  electronApp
}, testInfo) => {
  test.setTimeout(240_000)
  await waitForSessionReady(orcaPage)
  await waitForActiveWorktree(orcaPage)
  await writeSettings(orcaPage, {
    agentDefaultSurface: 'chat',
    experimentalNativeChat: true,
    theme: 'light'
  })
  await openCodexChat(orcaPage)
  await expect(orcaPage.getByText('Start a chat with Codex')).toBeVisible({ timeout: 20_000 })
  await captureAllSizes(orcaPage, electronApp, testInfo, '01-empty')

  await sendInCodexChat(orcaPage, 'Where am I?')

  await expect(orcaPage.getByText('Guest codex reply.')).toBeVisible({ timeout: 30_000 })
  await expect(orcaPage.getByText('Run a command?').first()).toBeVisible({ timeout: 30_000 })
  await captureAllSizes(orcaPage, electronApp, testInfo, '02-reply-and-approval')

  await orcaPage
    .getByRole('button', { name: /^Deny$/ })
    .first()
    .click()
  await expect
    .poll(() => readFakeCodexReport(fake)?.approvalResponses)
    .toEqual([{ decision: 'decline' }])
  expect((await waitForFakeCodexReport(fake)).turnInputs).toEqual([
    [{ type: 'text', text: 'Where am I?' }]
  ])
  await orcaPage.waitForTimeout(800)
  await orcaPage.screenshot({ path: testInfo.outputPath('03-approval-answered.png') })

  await orcaPage
    .getByRole('button', { name: /Lane model|Model/ })
    .first()
    .click()
  await orcaPage.waitForTimeout(600)
  await captureAllSizes(orcaPage, electronApp, testInfo, '04-model-picker')
  await orcaPage.keyboard.press('Escape')

  await orcaPage.getByRole('button', { name: 'Stop the agent' }).click()
  await expect.poll(() => readFakeCodexReport(fake)?.methods).toContain('turn/interrupt')
  await expect(orcaPage.getByText('Drafting a response')).toBeHidden({ timeout: 15_000 })
  await expect(orcaPage.getByRole('button', { name: 'Stop the agent' })).toBeHidden()
  await captureAllSizes(orcaPage, electronApp, testInfo, '05-stopped')
})
