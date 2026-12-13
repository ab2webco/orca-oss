import { beforeEach, describe, expect, it, vi } from 'vitest'

const { handlers } = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, args: unknown) => unknown>()
}))
vi.mock('electron', () => ({
  ipcMain: {
    removeHandler: vi.fn(),
    handle: vi.fn((channel: string, handler: (event: unknown, args: unknown) => unknown) =>
      handlers.set(channel, handler)
    )
  }
}))
const resolution = vi.hoisted(() => ({ resolve: vi.fn(async () => ({ ok: true })) }))
vi.mock('../plugins/plugin-git-source-resolution', () => ({
  resolvePluginGitSource: resolution.resolve
}))

import { registerPluginInstalledDetailsHandlers } from './plugin-installed-details-ipc'

describe('plugin installed-details handlers', () => {
  const manifest = { id: 'notes', publisher: 'acme' }
  const pluginService = {
    whenReady: vi.fn(async () => undefined),
    getDiscovered: () => [
      { pluginKey: 'acme.notes', manifest, rootDir: '/p', isDev: false },
      { pluginKey: 'acme.broken', rootDir: '/q', error: 'bad manifest', isDev: false }
    ],
    options: { userDataPath: '/user-data' }
  }

  beforeEach(() => {
    handlers.clear()
    registerPluginInstalledDetailsHandlers(pluginService as never)
  })

  it("returns an installed plugin's manifest, and null for an unreadable or unknown one", async () => {
    const read = handlers.get('plugins:getInstalledManifest')!
    await expect(read({}, { pluginKey: 'acme.notes' })).resolves.toBe(manifest)
    await expect(read({}, { pluginKey: 'acme.broken' })).resolves.toBeNull()
    await expect(read({}, { pluginKey: 'acme.gone' })).resolves.toBeNull()
  })

  it('resolves a Git source through the shared resolver and refuses a malformed request', async () => {
    const resolve = handlers.get('plugins:resolveGitSource')!
    await resolve({}, { url: 'https://example.com/p.git', ref: 'v1' })
    expect(resolution.resolve).toHaveBeenCalledWith({ url: 'https://example.com/p.git', ref: 'v1' })
    expect(() => resolve({}, { url: '' })).toThrow()
  })
})
