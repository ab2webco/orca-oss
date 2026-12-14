import { mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AGENT_IMAGE_MAX_BYTES } from '../../../shared/clipboard/clipboard-image'

const electron = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  picked: { canceled: false, filePaths: ['/Users/me/a.png', '/Users/me/b.pdf'] }
}))

vi.mock('electron', () => ({
  BrowserWindow: { fromWebContents: vi.fn(() => null) },
  dialog: { showOpenDialog: vi.fn(async () => electron.picked) },
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) =>
      electron.handlers.set(channel, handler),
    removeHandler: vi.fn()
  }
}))

const { discardConvertedAgentImages, registerChatAttachmentHandlers, saveConvertedAgentImage } =
  await import('./chat-attachment-ipc-handlers')

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00])
let root: string
let folders: { paste: () => string; temp: () => string }

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'orca-converted-'))
  folders = { paste: () => path.join(root, 'pastes'), temp: () => path.join(root, 'temp') }
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe('saveConvertedAgentImage', () => {
  it("keeps a local chat's converted photo with its pastes, as a private JPEG", async () => {
    const saved = await saveConvertedAgentImage(
      { name: 'IMG 0001 (copy).HEIC', bytes: JPEG, destination: 'chat-store' },
      folders
    )

    expect(path.dirname(path.dirname(saved))).toBe(path.join(root, 'pastes'))
    expect(path.basename(saved)).toBe('IMG 0001 _copy_.jpg')
    expect(new Uint8Array(await readFile(saved))).toEqual(JPEG)
    if (process.platform !== 'win32') {
      expect((await stat(saved)).mode & 0o777).toBe(0o600)
    }
  })

  it('refuses anything but JPEG bytes under the agent cap, for a known destination', async () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    const huge = new Uint8Array(AGENT_IMAGE_MAX_BYTES + 1)
    huge.set(JPEG)
    for (const args of [
      { name: 'a.heic', bytes: png, destination: 'chat-store' as const },
      { name: 'a.heic', bytes: huge, destination: 'temp' as const },
      { name: 'a.heic', bytes: JPEG, destination: 'elsewhere' as never }
    ]) {
      await expect(saveConvertedAgentImage(args, folders)).rejects.toThrow(
        'Not a converted chat image'
      )
    }
  })

  it('discards only the temp copies it wrote, never a paste or another file', async () => {
    const temp = await saveConvertedAgentImage(
      { name: 'scan.tiff', bytes: JPEG, destination: 'temp' },
      folders
    )
    const kept = await saveConvertedAgentImage(
      { name: 'scan.tiff', bytes: JPEG, destination: 'paste-folder' },
      folders
    )
    const foreign = path.join(root, 'mine.jpg')
    await writeFile(foreign, 'x')

    await discardConvertedAgentImages([temp, kept, foreign, 7])

    await expect(stat(temp)).rejects.toThrow()
    expect(await readdir(path.join(root, 'temp'))).toEqual([])
    await expect(stat(kept)).resolves.toBeTruthy()
    await expect(stat(foreign)).resolves.toBeTruthy()
  })
})

describe('registerChatAttachmentHandlers', () => {
  it('picks several files at once, and nothing when the dialog is cancelled', async () => {
    registerChatAttachmentHandlers()
    const pick = electron.handlers.get('shell:pickAttachments')!

    await expect(pick({ sender: {} })).resolves.toEqual(['/Users/me/a.png', '/Users/me/b.pdf'])
    const { dialog } = await import('electron')
    expect(dialog.showOpenDialog).toHaveBeenCalledWith({
      properties: ['openFile', 'multiSelections']
    })
    electron.picked = { canceled: true, filePaths: ['/ignored'] }
    await expect(pick({ sender: {} })).resolves.toEqual([])
    expect([...electron.handlers.keys()]).toEqual(
      expect.arrayContaining(['fs:saveConvertedImage', 'fs:discardConvertedImages'])
    )
  })
})
