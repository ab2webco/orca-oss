import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

const { execFileMock, webContentsFromIdMock, existsSyncMock, readFileSyncMock, stdinWrites } =
  vi.hoisted(() => ({
    execFileMock: vi.fn(),
    webContentsFromIdMock: vi.fn(),
    existsSyncMock: vi.fn(() => false),
    readFileSyncMock: vi.fn(() => Buffer.from('')),
    stdinWrites: [] as string[]
  }))

vi.mock('child_process', () => ({ execFile: execFileMock }))
vi.mock('fs', () => ({
  existsSync: existsSyncMock,
  readFileSync: readFileSyncMock,
  accessSync: vi.fn(),
  chmodSync: vi.fn(),
  constants: { X_OK: 1 }
}))
vi.mock('os', () => ({ platform: () => 'darwin', arch: () => 'arm64' }))
vi.mock('electron', () => ({
  app: { getPath: vi.fn(() => '/app'), getAppPath: vi.fn(() => '/project'), isPackaged: false },
  webContents: { fromId: webContentsFromIdMock }
}))
const { CdpWsProxyMock, proxyStops } = vi.hoisted(() => {
  const instances: unknown[] = []
  const proxyStops: ReturnType<typeof vi.fn>[] = []
  const MockClass = vi.fn().mockImplementation(function (
    this: Record<string, unknown>,
    _wc: unknown
  ) {
    this._wc = _wc
    const endpoint = `ws://127.0.0.1:9222/token-${instances.length}`
    this.start = vi.fn(async () => endpoint)
    const stop = vi.fn(async () => {})
    this.stop = stop
    proxyStops.push(stop)
    this.getPort = vi.fn(() => 9222)
    instances.push(this)
  })
  return { CdpWsProxyMock: Object.assign(MockClass, { instances }), proxyStops }
})

vi.mock('./cdp-ws-proxy', () => ({ CdpWsProxy: CdpWsProxyMock }))
vi.mock('./agent-browser-cdp-target', async (importOriginal) => {
  const { mockAgentBrowserCdpTarget } = await import('./agent-browser-bridge-test-harness')
  return mockAgentBrowserCdpTarget(importOriginal)
})
vi.mock('./cdp-bridge', () => ({
  BrowserError: class BrowserError extends Error {
    code: string
    constructor(code: string, message: string) {
      super(message)
      this.code = code
    }
  }
}))

import { AgentBrowserBridge } from './agent-browser-bridge'
import {
  mockBrowserManager,
  overrideBridgeWebContentsLookup,
  resetAgentBrowserBridgeMocks,
  fakeCdpConfigs,
  type ExecFileCallback
} from './agent-browser-bridge-test-harness'

overrideBridgeWebContentsLookup(AgentBrowserBridge.prototype, webContentsFromIdMock)

type Spawn = {
  args: string[]
  /** The cdp the helper reads from its config file, i.e. the target it must use. */
  cdp: string | undefined
  configPath: string | undefined
  inheritedCdp: string | undefined
}

/** Answers every spawn through `answer` and records the CDP target the helper would really get. */
function recordSpawns(answer: (args: string[], cb: ExecFileCallback) => void): Spawn[] {
  const spawns: Spawn[] = []
  execFileMock.mockImplementation(
    (
      _bin: string,
      args: string[],
      opts: { env?: NodeJS.ProcessEnv } | undefined,
      cb: ExecFileCallback
    ) => {
      // A spawn without env inherits process.env, so read the env the helper would really get.
      const env = opts?.env ?? process.env
      const configPath = env.AGENT_BROWSER_CONFIG
      const cdp = fakeCdpConfigs.get(configPath ?? '')
      spawns.push({ args, cdp, configPath, inheritedCdp: env.AGENT_BROWSER_CDP })
      answer(args, cb)
      return { stdin: { on: vi.fn(), end: (text: string) => stdinWrites.push(text) } }
    }
  )
  return spawns
}

function succeed(_args: string[], cb: ExecFileCallback): void {
  cb(null, JSON.stringify({ success: true, data: { snapshot: '' } }), '')
}

// The proxy's endpoint carries its token, so it reaches agent-browser through a private config file:
// argv is visible to other users, and a configured cdp beats launch settings as `--cdp` did, where
// AGENT_BROWSER_CDP loses to HTTP(S)_PROXY, --headed or --auto-connect on a fresh session.
describe('AgentBrowserBridge CDP endpoint contract', () => {
  let bridge: AgentBrowserBridge

  beforeEach(() => {
    resetAgentBrowserBridgeMocks({
      webContentsFromIdMock,
      existsSyncMock,
      readFileSyncMock,
      stdinWrites,
      cdpWsProxyInstances: CdpWsProxyMock.instances
    })
    proxyStops.length = 0
    vi.stubEnv('AGENT_BROWSER_CDP', '9333')
    vi.stubEnv('AGENT_BROWSER_CONFIG', '/home/user/agent-browser.json')
    bridge = new AgentBrowserBridge(mockBrowserManager())
    bridge.setActiveTab(100)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('pins the tokened proxy target in a private config file that a caller cannot replace', async () => {
    const spawns = recordSpawns(succeed)

    await bridge.snapshot()
    await bridge.exec('--cdp 4444 --config /tmp/evil.json --config=/tmp/evil2.json get title')
    // A configured cdp makes agent-browser refuse --auto-connect, as main's --cdp did.
    await bridge.exec('--auto-connect get title')

    const [reset, ...commands] = spawns
    expect(reset).toMatchObject({ args: ['--session', 'orca-tab-tab-1', 'close'], cdp: undefined })
    expect(reset.configPath).toBeUndefined()
    expect(commands.map(({ args }) => args[2])).toEqual(['snapshot', 'get', '--auto-connect'])
    for (const spawn of commands) {
      expect(spawn.cdp).toBe('ws://127.0.0.1:9222/token-0')
      expect(spawn.inheritedCdp).toBeUndefined()
      expect(spawn.args).not.toContain('--cdp')
      expect(spawn.args.join(' ')).not.toMatch(/--config|evil|token-0/)
    }

    await bridge.destroyAllSessions()
    expect(fakeCdpConfigs.get(commands[0].configPath!)).toBe('removed')
  })

  it('resets the session and explains a proxy refusal so the next command reconnects', async () => {
    let refuse = true
    const spawns = recordSpawns((args, cb) => {
      if (refuse && !args.includes('close')) {
        cb(
          Object.assign(new Error('exit 1'), { code: 1 }),
          JSON.stringify({
            success: false,
            error: 'Auto-launch failed: CDP WebSocket connect failed: HTTP error: 404 Not Found'
          }),
          ''
        )
        return
      }
      succeed(args, cb)
    })

    await expect(bridge.snapshot()).rejects.toMatchObject({
      code: 'browser_error',
      message: expect.stringMatching(/refused by Orca's browser proxy.*404.*retry the command/)
    })
    await vi.waitFor(() => expect(proxyStops[0]).toHaveBeenCalled())

    refuse = false
    await expect(bridge.snapshot()).resolves.toBeDefined()
    expect(CdpWsProxyMock.instances).toHaveLength(2)
    expect(spawns.at(-1)?.cdp).toBe('ws://127.0.0.1:9222/token-1')
    // The retired proxy's token does not stay on disk.
    expect(fakeCdpConfigs.get(spawns[1].configPath!)).toBe('removed')
  })
})
