/**
 * ORCA-1728: an image attached with the composer's + button reaches Codex as a local image the
 * app-server reads from disk, next to the typed text.
 */

import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { deflateSync } from 'node:zlib'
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

// A 400x300 gradient PNG, large enough that a thumbnail is visibly the image.
function gradientPng(width: number, height: number): Buffer {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k += 1) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    return c >>> 0
  })
  const crc = (bytes: Buffer): number => {
    let c = 0xffffffff
    for (const byte of bytes) {
      c = crcTable[(c ^ byte) & 0xff]! ^ (c >>> 8)
    }
    return (c ^ 0xffffffff) >>> 0
  }
  const chunk = (type: string, data: Buffer): Buffer => {
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data])
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE(crc(body), body.length + 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8)
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y += 1) {
    const row = y * (width * 3 + 1)
    for (let x = 0; x < width; x += 1) {
      raw.set([(x * 255) / width, (y * 255) / height, 160], row + 1 + x * 3)
    }
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

const fake = installFakeCodex()
test.use({ launchEnv: fake.env })

test('an attached image reaches Codex as a local image', async ({
  orcaPage,
  electronApp
}, testInfo) => {
  test.setTimeout(180_000)
  const imagePath = path.join(mkdtempSync(path.join(tmpdir(), 'codex-chat-image-')), 'shot.png')
  writeFileSync(imagePath, gradientPng(400, 300))
  writeFileSync(testInfo.outputPath('00-source.png'), gradientPng(400, 300))
  await electronApp.evaluate(({ dialog }, selected) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [selected], bookmarks: [] })
  }, imagePath)

  await waitForSessionReady(orcaPage)
  await waitForActiveWorktree(orcaPage)
  await writeSettings(orcaPage, { agentDefaultSurface: 'chat', experimentalNativeChat: true })
  await openCodexChat(orcaPage)
  await expect(orcaPage.getByText('Start a chat with Codex')).toBeVisible({ timeout: 20_000 })

  await orcaPage.getByRole('button', { name: 'Attach file' }).click()
  await expect(orcaPage.getByText('Image #1').first()).toBeVisible({ timeout: 15_000 })
  await orcaPage.screenshot({ path: testInfo.outputPath('01-attached.png') })
  await sendInCodexChat(orcaPage, 'What is in this image?')

  await expect
    .poll(() => readFakeCodexReport(fake)?.turnInputs.length ?? 0, { timeout: 30_000 })
    .toBe(1)
  const [input] = (await waitForFakeCodexReport(fake)).turnInputs as Record<string, unknown>[][]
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
