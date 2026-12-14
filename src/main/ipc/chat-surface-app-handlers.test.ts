import { beforeEach, describe, expect, it, vi } from 'vitest'

const { handlers, send, getLinkPreview } = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, ...args: unknown[]) => unknown>(),
  send: vi.fn(),
  getLinkPreview: vi.fn()
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, ...args: unknown[]) => unknown) =>
      handlers.set(channel, handler),
    removeHandler: (channel: string) => handlers.delete(channel)
  },
  webContents: {
    fromId: (id: number) => (id === 3 ? { isDestroyed: () => false, send } : undefined)
  }
}))
vi.mock('../claude/claude-sdk-connection', () => ({ openClaudeSdkConnection: vi.fn() }))
vi.mock('../agent-session-adapter/claude-structured-launch', () => ({
  resolveClaudeStructuredLaunch: vi.fn()
}))
vi.mock('../link-preview/link-preview', () => ({ getLinkPreview }))
vi.mock('../startup/quit/installed-bundle-replacement', () => ({
  isInstalledBundleReplaced: vi.fn(async () => true),
  recordLaunchBundleIdentity: vi.fn()
}))

import { claudeStructuredSessions } from '../agent-session-adapter/claude-structured-session-registry'
import {
  registerChatSurfaceAppHandlers,
  setStructuredSessionsHeldRecipient
} from './chat-surface-app-handlers'

const worktree = { worktreeId: 'repo::/tmp/wt', cwd: '/tmp/wt' } as never

describe('chat surface app handlers', () => {
  beforeEach(() => {
    send.mockClear()
    getLinkPreview.mockReset()
    setStructuredSessionsHeldRecipient(3)
    registerChatSurfaceAppHandlers()
  })

  it("tells the main window's renderer when this process starts holding a structured chat", async () => {
    const internal = claudeStructuredSessions as unknown as {
      make: () => { close: () => Promise<void> }
    }
    internal.make = () => ({ close: async () => {} })

    expect(await handlers.get('app:holdsStructuredAgentSessions')?.({})).toBe(false)
    claudeStructuredSessions.create('session-aaaa1111', worktree)

    expect(send).toHaveBeenCalledWith('app:structuredAgentSessionsHeldChanged', true)
    expect(await handlers.get('app:holdsStructuredAgentSessions')?.({})).toBe(true)
    await claudeStructuredSessions.close('session-aaaa1111')
    expect(send).toHaveBeenLastCalledWith('app:structuredAgentSessionsHeldChanged', false)
  })

  it('answers a link preview only for a request that names a URL', async () => {
    getLinkPreview.mockResolvedValue({ kind: 'unavailable' })

    await handlers.get('linkPreview:get')?.({}, { url: 'https://example.com' })
    expect(getLinkPreview).toHaveBeenCalledWith({ url: 'https://example.com' })
    expect(await handlers.get('linkPreview:get')?.({}, { url: 42 })).toEqual({
      kind: 'unavailable'
    })
    expect(getLinkPreview).toHaveBeenCalledTimes(1)
  })

  it('reports a replaced bundle only to a window renderer', async () => {
    const sender = (type: string) => ({ sender: { isDestroyed: () => false, getType: () => type } })

    expect(await handlers.get('app:isInstalledBundleReplaced')?.(sender('window'))).toBe(true)
    expect(await handlers.get('app:isInstalledBundleReplaced')?.(sender('webview'))).toBe(false)
  })
})
