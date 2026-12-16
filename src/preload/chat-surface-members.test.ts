import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { PreloadApi } from './api-types'

const { exposeInMainWorld, invoke, on, removeListener, send, sendSync } = vi.hoisted(() => ({
  exposeInMainWorld: vi.fn(),
  invoke: vi.fn(),
  on: vi.fn(),
  removeListener: vi.fn(),
  send: vi.fn(),
  sendSync: vi.fn()
}))

vi.mock('electron', () => ({
  contextBridge: { exposeInMainWorld },
  ipcRenderer: { invoke, on, removeListener, send, sendSync },
  webFrame: {
    getZoomFactor: vi.fn(() => 1),
    setZoomFactor: vi.fn(),
    setVisualZoomLevelLimits: vi.fn()
  },
  webUtils: { getPathForFile: vi.fn((file: { name: string }) => `/picked/${file.name}`) }
}))

vi.mock('@electron-toolkit/preload', () => ({ electronAPI: {} }))

describe('native preload chat surface members', () => {
  const originalContextIsolated = Object.getOwnPropertyDescriptor(process, 'contextIsolated')

  beforeEach(() => {
    vi.resetModules()
    exposeInMainWorld.mockReset()
    invoke.mockReset()
    on.mockReset()
    removeListener.mockReset()
    send.mockReset()
    sendSync.mockReset()
    Object.defineProperty(process, 'contextIsolated', { configurable: true, value: true })
    vi.stubGlobal('window', {
      addEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
      removeEventListener: vi.fn()
    })
    vi.stubGlobal('document', { addEventListener: vi.fn() })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    if (originalContextIsolated) {
      Object.defineProperty(process, 'contextIsolated', originalContextIsolated)
    } else {
      Reflect.deleteProperty(process, 'contextIsolated')
    }
  })

  const loadApi = async (): Promise<PreloadApi> => {
    await import('./index')
    return exposeInMainWorld.mock.calls.find(([name]) => name === 'api')?.[1] as PreloadApi
  }

  it('names a dropped or pasted file by its path on this machine', async () => {
    const api = await loadApi()
    expect(api.fs.getPathForFile?.({ name: 'shot.png' } as File)).toBe('/picked/shot.png')
  })

  it('reads a folder workspace by id from main', async () => {
    invoke.mockResolvedValue({ id: 'fw-1' })
    const api = await loadApi()
    await expect(api.folderWorkspaces.get({ folderWorkspaceId: 'fw-1' })).resolves.toEqual({
      id: 'fw-1'
    })
    expect(invoke).toHaveBeenCalledWith('folderWorkspaces:get', { folderWorkspaceId: 'fw-1' })
  })

  it("passes readSession's options to main", async () => {
    invoke.mockResolvedValue({ messages: [] })
    const api = await loadApi()
    await api.nativeChat.readSession('claude', 'sess-1', 20, undefined, { beforeOffset: 4 })
    expect(invoke).toHaveBeenCalledWith(
      'nativeChat:readSession',
      expect.objectContaining({ sessionId: 'sess-1', limit: 20, beforeOffset: 4 })
    )
  })

  it("leaves out members whose features this build lacks, so the window's guards skip them", async () => {
    const api = await loadApi()
    expect(api.nativeChat.publishVisualGuestTheme).toBeUndefined()
    expect(api.nativeChat.captureFrame).toBeUndefined()
    expect(api.shell.confirmUncHostAccess).toBeUndefined()
    expect(api.repos.listWslMoved).toBeUndefined()
    expect(api.rateLimits.readAntigravityUsageForTarget).toBeUndefined()
    expect(api.runtimeEnvironments.wslHosts).toBeUndefined()
    expect(api.runtimeEnvironments.listRelayedWslHosts).toBeUndefined()
  })

  it('answers no preview URL without asking main', async () => {
    const api = await loadApi()
    await expect(
      api.fs.grantRuntimeFilePreview({
        environmentId: 'env-1',
        worktree: 'id:wt-1',
        relativePath: 'clip.mp4'
      })
    ).resolves.toBeNull()
    expect(invoke).not.toHaveBeenCalled()
  })

  it("asks main for the CLI auto-update state and follows main's changes", async () => {
    const api = await loadApi()
    invoke.mockResolvedValueOnce({ agent: 'claude', status: 'running', targetVersion: '2.0.0' })
    await expect(api.agentCliAutoUpdate.getState()).resolves.toEqual({
      agent: 'claude',
      status: 'running',
      targetVersion: '2.0.0'
    })
    expect(invoke).toHaveBeenCalledWith('agentCliAutoUpdate:getState')
    invoke.mockResolvedValueOnce({ claimed: true })
    await expect(api.agentCliAutoUpdate.claimPrompt()).resolves.toEqual({ claimed: true })
    expect(invoke).toHaveBeenCalledWith('agentCliAutoUpdate:claimPrompt')
    const listener = vi.fn()
    const stop = api.agentCliAutoUpdate.onChanged(listener)
    const handler = on.mock.calls.find((call) => call[0] === 'agentCliAutoUpdate:changed')?.[1]
    handler?.({}, { agent: 'claude', status: 'idle' })
    expect(listener).toHaveBeenCalledWith({ agent: 'claude', status: 'idle' })
    stop()
    expect(removeListener).toHaveBeenCalledWith('agentCliAutoUpdate:changed', handler)
  })

  it("gives the renderer upstream's not_permitted for main's panel_forbidden, and other outcomes as they are", async () => {
    const api = await loadApi()
    const call = { sessionToken: 't'.repeat(43), action: 'orca.terminal.send' }
    invoke.mockResolvedValueOnce({ ok: false, code: 'panel_forbidden', error: 'not for panels' })
    await expect(api.plugins.panelAction(call)).resolves.toEqual({
      ok: false,
      code: 'not_permitted',
      error: 'not for panels'
    })
    invoke.mockResolvedValueOnce({ ok: false, code: 'rate_limited', error: 'slow down' })
    await expect(api.plugins.panelAction(call)).resolves.toEqual({
      ok: false,
      code: 'rate_limited',
      error: 'slow down'
    })
    expect(invoke).toHaveBeenCalledWith('plugins:panelAction', call)
  })

  it("serves our marketplace preview as is and upstream's with the manifest in upstream's shape", async () => {
    const manifest = {
      manifestVersion: 1,
      id: 'worklog',
      publisher: 'acme',
      name: 'Worklog',
      version: '1.2.0',
      engines: { orca: '>=1.0.0' },
      pluginApi: 1,
      contributes: {
        panels: [],
        commands: [],
        events: [],
        languagePacks: [],
        keybindings: [],
        vmRecipes: [],
        agents: [],
        automations: [],
        skills: [],
        gameScenes: [],
        settings: []
      },
      capabilities: [{ kind: 'storage' }]
    }
    const preview = { pluginKey: 'acme.worklog', manifest, official: false, bundled: false }
    invoke.mockResolvedValue(preview)
    const api = await loadApi()
    const args = { marketplaceSourceId: 'community', pluginKey: 'acme.worklog' }

    await expect(api.plugins.previewMarketplaceInstall(args)).resolves.toBe(preview)
    const shown = await api.plugins.previewMarketplacePlugin(args)
    expect(shown.pluginKey).toBe('acme.worklog')
    expect(shown.manifest.capabilities).toEqual([{ kind: 'storage:own' }])
    expect(shown.manifest.contributes).not.toHaveProperty('agents')
    const update = await api.plugins.previewMarketplaceUpdate({ pluginKey: 'acme.worklog' })
    expect(update.manifest.capabilities).toEqual([{ kind: 'storage:own' }])
    expect(invoke.mock.calls.map(([channel]) => channel)).toEqual([
      'plugins:previewMarketplacePlugin',
      'plugins:previewMarketplacePlugin',
      'plugins:previewMarketplaceUpdate'
    ])
  })

  it("writes a plugin setting upstream's way: ok or the error, and only values our settings store", async () => {
    const api = await loadApi()
    const setting = { pluginKey: 'acme.worklog', key: 'token-label' }

    invoke.mockResolvedValueOnce([])
    await expect(api.plugins.setSetting({ ...setting, value: 'work' })).resolves.toEqual({
      ok: true
    })
    expect(invoke).toHaveBeenCalledWith('plugins:setSetting', { ...setting, value: 'work' })

    invoke.mockRejectedValueOnce(
      new Error(
        "Error invoking remote method 'plugins:setSetting': Error: plugin acme.worklog does not declare setting token-label"
      )
    )
    await expect(api.plugins.setSetting({ ...setting, value: 3 })).resolves.toEqual({
      ok: false,
      error: 'plugin acme.worklog does not declare setting token-label'
    })

    invoke.mockClear()
    for (const value of [null, ['a'], { nested: true }]) {
      await expect(api.plugins.setSetting({ ...setting, value })).resolves.toMatchObject({
        ok: false
      })
    }
    expect(invoke).not.toHaveBeenCalled()
  })

  it('reads the chats this desktop created on paired hosts from main', async () => {
    invoke.mockResolvedValue(['chat-a'])
    const api = await loadApi()
    await expect(api.runtimeEnvironments.desktopCreatedChatIds?.()).resolves.toEqual(['chat-a'])
    expect(invoke).toHaveBeenCalledWith('runtimeEnvironments:desktopCreatedChatIds')
  })

  it('keeps browser pages on the server, since this desktop hosts none for a paired host', async () => {
    const api = await loadApi()
    await expect(
      api.runtimeEnvironments.prepareBrowserClientHostPlacement({ selector: 'desk' })
    ).resolves.toEqual({ kind: 'server' })
    expect(invoke).not.toHaveBeenCalledWith(
      'runtimeEnvironments:prepareBrowserClientHostPlacement',
      expect.anything()
    )
  })

  it("answers empty for plugin contributions this build's plugins cannot make", async () => {
    const api = await loadApi()
    await expect(api.plugins.listThemes()).resolves.toEqual([])
    await expect(api.plugins.listSyntaxes()).resolves.toEqual([])
    await expect(api.plugins.getInstallCounts()).resolves.toEqual({})
  })

  it("asks main for a Git source's pinned commit before installing it", async () => {
    invoke.mockResolvedValue({ ok: true })
    const api = await loadApi()
    await api.plugins.resolveGitSource({ url: 'https://example.com/p.git', ref: '' })
    expect(invoke).toHaveBeenCalledWith('plugins:resolveGitSource', {
      url: 'https://example.com/p.git',
      ref: ''
    })
  })
})
