import { beforeEach, describe, expect, it, vi } from 'vitest'
import { applyGuestPreCompactGate } from './claude/precompact-gate-install'

const mocks = vi.hoisted(() => ({
  getActiveMultiplexer: vi.fn(),
  getSshFilesystemProvider: vi.fn()
}))

vi.mock('./ipc/ssh', () => ({
  getActiveMultiplexer: mocks.getActiveMultiplexer
}))

vi.mock('./providers/ssh-filesystem-dispatch', () => ({
  getSshFilesystemProvider: mocks.getSshFilesystemProvider
}))

const { ensureRemoteConfigDirPreCompactGate } = await import('./remote-claude-config-dir-gate')

const HOME = '/home/u'
const GATED_HOME = JSON.stringify(applyGuestPreCompactGate({}))

type Settings = {
  theme?: string
  modelSettings?: unknown
  hooks?: Record<string, { matcher?: string; hooks: { command: string }[] }[]>
}

function remoteFiles(files: Record<string, string>) {
  const written: Record<string, string> = {}
  const fsProvider = {
    readFile: vi.fn(async (path: string) => {
      if (!(path in files)) {
        throw new Error(`ENOENT: no such file or directory, open '${path}'`)
      }
      return { content: files[path], isBinary: false }
    }),
    createDir: vi.fn(async () => undefined),
    writeFile: vi.fn(async (path: string, content: string) => {
      written[path] = content
    })
  }
  mocks.getSshFilesystemProvider.mockReturnValue(fsProvider)
  return { fsProvider, written }
}

function gateOf(settings: Settings) {
  return settings.hooks?.PreCompact?.[0]
}

describe('ensureRemoteConfigDirPreCompactGate (ORCA-1595)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getActiveMultiplexer.mockReturnValue({
      request: vi.fn(async () => ({ resolvedPath: `${HOME}/` }))
    })
  })

  it("gives a custom config dir the home's gate and keeps its keys, with no window seed", async () => {
    const { written } = remoteFiles({
      [`${HOME}/.claude/settings.json`]: GATED_HOME,
      '/work/claude/settings.json': JSON.stringify({ theme: 'dark' })
    })

    await expect(
      ensureRemoteConfigDirPreCompactGate({ connectionId: 'ssh-1', configDir: '/work/claude/' })
    ).resolves.toBe(true)

    const settings = JSON.parse(written['/work/claude/settings.json']) as Settings
    expect(settings.theme).toBe('dark')
    expect(gateOf(settings)?.matcher).toBe('auto')
    expect(gateOf(settings)?.hooks[0]?.command).toContain(
      '"$HOME/.orca/agent-hooks/claude-precompact-gate.sh"'
    )
    expect(settings.modelSettings).toBeUndefined()
  })

  it('creates the settings file in a config dir that has none', async () => {
    const { fsProvider, written } = remoteFiles({ [`${HOME}/.claude/settings.json`]: GATED_HOME })

    await ensureRemoteConfigDirPreCompactGate({
      connectionId: 'ssh-1',
      configDir: '~/.claude-work'
    })

    expect(fsProvider.createDir).toHaveBeenCalledWith(`${HOME}/.claude-work`)
    expect(gateOf(JSON.parse(written[`${HOME}/.claude-work/settings.json`]))?.matcher).toBe('auto')
  })

  it('leaves the dir alone while the host home has no gate, as on an unprobed host', async () => {
    const { fsProvider } = remoteFiles({
      [`${HOME}/.claude/settings.json`]: JSON.stringify({ hooks: {} })
    })

    await expect(
      ensureRemoteConfigDirPreCompactGate({ connectionId: 'ssh-1', configDir: '/work/claude' })
    ).resolves.toBe(false)
    expect(fsProvider.writeFile).not.toHaveBeenCalled()
  })

  it.each([undefined, ' ', `${HOME}/.claude`, 'relative/dir'])(
    'does nothing for config dir %j',
    async (configDir) => {
      const { fsProvider } = remoteFiles({ [`${HOME}/.claude/settings.json`]: GATED_HOME })

      await expect(
        ensureRemoteConfigDirPreCompactGate({ connectionId: 'ssh-1', configDir })
      ).resolves.toBe(false)
      expect(fsProvider.writeFile).not.toHaveBeenCalled()
    }
  )

  it('leaves a settings file it cannot parse untouched', async () => {
    const { fsProvider } = remoteFiles({
      [`${HOME}/.claude/settings.json`]: GATED_HOME,
      '/work/claude/settings.json': '{ not json'
    })

    await expect(
      ensureRemoteConfigDirPreCompactGate({ connectionId: 'ssh-1', configDir: '/work/claude' })
    ).resolves.toBe(false)
    expect(fsProvider.writeFile).not.toHaveBeenCalled()
  })

  it('skips the write when the dir already has the gate', async () => {
    const { fsProvider } = remoteFiles({
      [`${HOME}/.claude/settings.json`]: GATED_HOME,
      '/work/claude/settings.json': GATED_HOME
    })

    await expect(
      ensureRemoteConfigDirPreCompactGate({ connectionId: 'ssh-1', configDir: '/work/claude' })
    ).resolves.toBe(true)
    expect(fsProvider.writeFile).not.toHaveBeenCalled()
  })
})
