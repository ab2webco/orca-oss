import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  CLIPBOARD_IMAGE_MAX_SOURCE_BYTES,
  CLIPBOARD_IMAGE_TOO_LARGE_ERROR
} from '../../../shared/clipboard/clipboard-image'
import { pasteEventImagePng, saveRequestedClipboardImage } from './chat-clipboard-image-save'

const mocks = vi.hoisted(() => ({
  createFromBuffer: vi.fn((buffer: Buffer) => ({
    isEmpty: () => buffer.byteLength === 0 || buffer[0] === 0,
    getSize: () => ({ width: 4, height: 3 }),
    toPNG: () => Buffer.from('png-of-event-image'),
    resize: () => ({ toPNG: () => Buffer.from('resized') })
  })),
  readImage: vi.fn(),
  writeFile: vi.fn(async (_path: string, _data: Buffer) => undefined),
  mkdir: vi.fn(async () => undefined),
  saveInRuntime: vi.fn(async () => '/runtime/orca-paste.png')
}))

vi.mock('electron', () => ({
  app: { getPath: (name: string) => (name === 'temp' ? '/os-temp' : '/user-data') },
  clipboard: { readImage: mocks.readImage, readBuffer: () => Buffer.alloc(0) },
  nativeImage: { createFromBuffer: mocks.createFromBuffer }
}))
vi.mock('node:fs/promises', () => {
  const fsMock = { writeFile: mocks.writeFile, mkdir: mocks.mkdir, open: vi.fn() }
  return { ...fsMock, default: fsMock }
})
vi.mock('../../native-chat/paste-files/native-chat-paste-files', () => ({
  nativeChatPasteFolder: () => '/user-data/native-chat-pastes'
}))
vi.mock('../clipboard-runtime-image-upload', () => ({
  saveClipboardImageBufferInRuntime: mocks.saveInRuntime
}))
vi.mock('../../providers/ssh-filesystem-dispatch', () => ({
  requireSshFilesystemProvider: vi.fn()
}))

afterEach(() => {
  vi.clearAllMocks()
})

// A whole 2x3 RGBA PNG, as upstream's notes-image admission test uses.
const NOTES_PNG = Uint8Array.from([
  137, 80, 78, 71, 13, 10, 26, 10, 0, 0, 0, 13, 73, 72, 68, 82, 0, 0, 0, 2, 0, 0, 0, 3, 8, 6, 0, 0,
  0, 185, 234, 222, 129, 0, 0, 0, 27, 73, 68, 65, 84, 120, 156, 99, 96, 208, 8, 168, 88, 112, 226,
  131, 4, 3, 132, 114, 200, 96, 128, 80, 19, 118, 0, 0, 146, 219, 11, 161, 109, 59, 12, 242, 0, 0,
  0, 0, 73, 69, 78, 68, 174, 66, 96, 130
])

function pngHeader(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(33)
  bytes.set([137, 80, 78, 71, 13, 10, 26, 10], 0)
  const view = new DataView(bytes.buffer)
  view.setUint32(8, 13)
  bytes.set([73, 72, 68, 82], 12)
  view.setUint32(16, width)
  view.setUint32(20, height)
  return bytes
}

function writtenPath(): string {
  return mocks.writeFile.mock.calls[0][0]
}

describe('pasteEventImagePng', () => {
  it('encodes the paste event bytes as the saved PNG', async () => {
    const png = await pasteEventImagePng(new Uint8Array([1, 2, 3, 4]))
    expect(png?.toString()).toBe('png-of-event-image')
    expect([...mocks.createFromBuffer.mock.calls[0][0]]).toEqual([1, 2, 3, 4])
  })

  it('returns null when nothing usable was sent or the bytes are no image', async () => {
    await expect(pasteEventImagePng(undefined)).resolves.toBeNull()
    await expect(pasteEventImagePng('not bytes')).resolves.toBeNull()
    await expect(pasteEventImagePng(new Uint8Array())).resolves.toBeNull()
    expect(mocks.createFromBuffer).not.toHaveBeenCalled()
    await expect(pasteEventImagePng(new Uint8Array([0, 1]))).resolves.toBeNull()
  })

  it('refuses an oversized image before decoding it', async () => {
    await expect(
      pasteEventImagePng(new Uint8Array(CLIPBOARD_IMAGE_MAX_SOURCE_BYTES + 1))
    ).rejects.toThrow(CLIPBOARD_IMAGE_TOO_LARGE_ERROR)
    await expect(pasteEventImagePng(pngHeader(100_000, 100_000))).rejects.toThrow(
      CLIPBOARD_IMAGE_TOO_LARGE_ERROR
    )
    expect(mocks.createFromBuffer).not.toHaveBeenCalled()
  })
})

describe('saveRequestedClipboardImage', () => {
  const clipboardPng = vi.fn(async () => Buffer.from('png-of-clipboard'))

  it('saves the paste event image instead of a later clipboard read', async () => {
    const path = await saveRequestedClipboardImage(
      { eventImageBytes: new Uint8Array([1]) },
      clipboardPng
    )
    expect(clipboardPng).not.toHaveBeenCalled()
    expect(path).toMatch(/^\/os-temp\/orca-paste-\d+-[\w-]+\.png$/)
    expect(String(mocks.writeFile.mock.calls[0][1])).toBe('png-of-event-image')
  })

  it('reads the clipboard when the paste event bytes hold no image', async () => {
    for (const eventImageBytes of [new Uint8Array(), new Uint8Array([0, 1])]) {
      await saveRequestedClipboardImage({ eventImageBytes }, clipboardPng)
    }
    expect(clipboardPng).toHaveBeenCalledTimes(2)
    expect(String(mocks.writeFile.mock.calls[1][1])).toBe('png-of-clipboard')
  })

  it('returns null and writes nothing when neither source holds an image', async () => {
    await expect(saveRequestedClipboardImage(undefined, async () => null)).resolves.toBeNull()
    expect(mocks.writeFile).not.toHaveBeenCalled()
  })

  it('saves a drawn notes PNG as sent, without reading the clipboard', async () => {
    await saveRequestedClipboardImage({ png: NOTES_PNG }, clipboardPng)
    expect(clipboardPng).not.toHaveBeenCalled()
    expect([...mocks.writeFile.mock.calls[0][1]]).toEqual([...NOTES_PNG])
  })

  it('refuses a notes image that is not a whole PNG', async () => {
    await expect(
      saveRequestedClipboardImage({ png: NOTES_PNG.subarray(0, 60) }, clipboardPng)
    ).rejects.toThrow('Notes image is not a PNG Orca can save.')
    expect(mocks.writeFile).not.toHaveBeenCalled()
    expect(clipboardPng).not.toHaveBeenCalled()
  })

  it("keeps a chat composer's paste in Orca's paste folder so its draft can restore it", async () => {
    await saveRequestedClipboardImage(
      { forNativeChatDraft: true, forStructuredChat: true },
      clipboardPng
    )
    expect(mocks.mkdir).toHaveBeenCalledWith('/user-data/native-chat-pastes', { recursive: true })
    expect(writtenPath()).toMatch(/^\/user-data\/native-chat-pastes\/orca-paste-\d+-[\w-]+\.png$/)
  })

  it('sends a paste for a paired server through that server', async () => {
    await expect(
      saveRequestedClipboardImage({ runtimeEnvironmentId: 'env-1' }, clipboardPng)
    ).resolves.toBe('/runtime/orca-paste.png')
    expect(mocks.saveInRuntime).toHaveBeenCalledWith(
      '/user-data',
      'env-1',
      Buffer.from('png-of-clipboard')
    )
  })

  it("refuses a paired server chat's attachment instead of saving it somewhere it cannot see", async () => {
    await expect(
      saveRequestedClipboardImage(
        {
          runtimeEnvironmentId: 'env-1',
          agentSessionAttachment: { sessionId: 'chat-0001', expectedEnvironmentRuntimeId: 'rt-1' }
        },
        clipboardPng
      )
    ).rejects.toThrow('not available in this build')
    expect(mocks.saveInRuntime).not.toHaveBeenCalled()
    expect(mocks.writeFile).not.toHaveBeenCalled()
  })
})
