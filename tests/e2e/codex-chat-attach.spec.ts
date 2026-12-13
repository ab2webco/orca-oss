/**
 * ORCA-1728: an image attached with the composer's + button reaches Codex as a local image the
 * app-server reads from disk, next to the typed text.
 */

import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test, expect } from './helpers/orca-app'
import { waitForActiveWorktree, waitForSessionReady } from './helpers/store'
import { writeSettings } from './helpers/settings-write'
import {
  installFakeCodex,
  openCodexChat,
  readFakeCodexReport,
  sendInCodexChat
} from './helpers/codex-chat-fake'

// A 1x1 PNG.
const PIXEL_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==',
  'base64'
)

const fake = installFakeCodex()
test.use({ launchEnv: fake.env })

test('an attached image reaches Codex as a local image', async ({
  orcaPage,
  electronApp
}, testInfo) => {
  test.setTimeout(180_000)
  const imagePath = path.join(mkdtempSync(path.join(tmpdir(), 'codex-chat-image-')), 'shot.png')
  writeFileSync(imagePath, PIXEL_PNG)
  await electronApp.evaluate(({ dialog }, selected) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [selected], bookmarks: [] })
  }, imagePath)

  await waitForSessionReady(orcaPage)
  await waitForActiveWorktree(orcaPage)
  await writeSettings(orcaPage, { agentDefaultSurface: 'chat' })
  await openCodexChat(orcaPage)
  await expect(orcaPage.getByText('Start a chat with Codex')).toBeVisible({ timeout: 20_000 })

  await orcaPage.getByRole('button', { name: 'Attach file' }).click()
  await expect(orcaPage.getByText('Image #1').first()).toBeVisible({ timeout: 15_000 })
  await orcaPage.screenshot({ path: testInfo.outputPath('01-attached.png') })
  await sendInCodexChat(orcaPage, 'What is in this image?')

  await expect
    .poll(() => readFakeCodexReport(fake)?.turnInputs.length ?? 0, { timeout: 30_000 })
    .toBe(1)
  const [input] = readFakeCodexReport(fake)!.turnInputs as Record<string, unknown>[][]
  expect(input).toEqual(
    expect.arrayContaining([
      { type: 'localImage', path: expect.stringMatching(/\.png$/) },
      expect.objectContaining({
        type: 'text',
        text: expect.stringContaining('What is in this image?')
      })
    ])
  )
  await expect(orcaPage.getByText('Guest codex reply.')).toBeVisible({ timeout: 30_000 })
  await orcaPage.screenshot({ path: testInfo.outputPath('02-sent.png') })
})
