import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  setAppEnvironment,
  type AppEnvironment
} from '../../../shared/app-lifecycle/app-environment'
import { restoreNativeChatPastes } from '../../native-chat/paste-files/native-chat-paste-files'
import { registerChatPasteHandlers, saveChatPastedTextAsFile } from './chat-paste-ipc-handlers'

const ipc = vi.hoisted(() => ({
  handlers: new Map<string, (...args: unknown[]) => unknown>(),
  trusted: true,
  pasteReads: [] as unknown[][]
}))

vi.mock('electron', () => ({
  clipboard: {},
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) =>
      ipc.handlers.set(channel, handler),
    removeHandler: vi.fn()
  }
}))
vi.mock('../clipboard-ipc-handlers', () => ({
  assertTrustedClipboardSender: vi.fn(),
  assertTrustedClipboardTextSender: vi.fn(),
  isTrustedClipboardRenderer: () => ipc.trusted
}))
vi.mock('./chat-clipboard-paste-content', () => ({
  readClipboardPasteContent: (...args: unknown[]) => {
    ipc.pasteReads.push(args)
    return { text: '', filePaths: [], linkHtml: '', hasImage: null }
  }
}))

let userData: string

beforeEach(async () => {
  userData = await mkdtemp(path.join(tmpdir(), 'orca-chat-paste-'))
  setAppEnvironment({ getPath: () => userData } as unknown as AppEnvironment)
})

afterEach(async () => {
  await rm(userData, { recursive: true, force: true })
})

describe('saveChatPastedTextAsFile', () => {
  it('saves the paste where draft restore counts it as kept', async () => {
    const filePath = await saveChatPastedTextAsFile({ text: 'a long paste' })

    expect(path.basename(filePath)).toMatch(/^orca-paste-\d+-.+\.txt$/)
    expect(await readFile(filePath, 'utf8')).toBe('a long paste')
    expect(await restoreNativeChatPastes([filePath])).toEqual([
      { path: filePath, kept: true, exists: true }
    ])
  })

  it("refuses a paired server's chat, whose pastes that server stores", async () => {
    await expect(
      saveChatPastedTextAsFile({ text: 'x', runtimeEnvironmentId: 'env-1' })
    ).rejects.toThrow(/paired server/)
  })

  it('refuses a request without text', async () => {
    await expect(saveChatPastedTextAsFile({})).rejects.toThrow('Pasted text is missing.')
  })
})

describe('clipboard:readPasteContent', () => {
  it('reads the whole paste for the main window, and text only for a dashboard popout', async () => {
    registerChatPasteHandlers()
    const read = ipc.handlers.get('clipboard:readPasteContent')!

    await read({ sender: {} }, { linkHtml: true })
    ipc.trusted = false
    await read({ sender: {} }, { linkHtml: true })

    expect(ipc.pasteReads).toEqual([
      [{ linkHtml: true }, false],
      [{ linkHtml: true }, true]
    ])
  })
})
