import { mkdtemp, readFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  setAppEnvironment,
  type AppEnvironment
} from '../../../shared/app-lifecycle/app-environment'
import { restoreNativeChatPastes } from '../../native-chat/paste-files/native-chat-paste-files'
import { saveChatPastedTextAsFile } from './chat-paste-ipc-handlers'

vi.mock('electron', () => ({
  clipboard: {},
  ipcMain: { handle: vi.fn(), removeHandler: vi.fn() }
}))
vi.mock('../clipboard-ipc-handlers', () => ({ assertTrustedClipboardSender: vi.fn() }))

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
