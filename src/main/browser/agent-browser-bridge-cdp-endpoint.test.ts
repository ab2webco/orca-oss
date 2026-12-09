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
  type ExecFileCallback
} from './agent-browser-bridge-test-harness'

overrideBridgeWebContentsLookup(AgentBrowserBridge.prototype, webContentsFromIdMock)

type Spawn = { args: string[]; cdp: string | undefined }

/** Answers every spawn through `answer` and records its argv beside its AGENT_BROWSER_CDP. */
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
      spawns.push({ args, cdp: (opts?.env ?? process.env).AGENT_BROWSER_CDP })
      answer(args, cb)
      return { stdin: { on: vi.fn(), end: (text: string) => stdinWrites.push(text) } }
    }
  )
  return spawns
}

function succeed(_args: string[], cb: ExecFileCallback): void {
  cb(null, JSON.stringify({ success: true, data: { snapshot: '' } }), '')
}

// The proxy's endpoint carries its token, so it reaches agent-browser only through env: argv is visible to other users.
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
    bridge = new AgentBrowserBridge(mockBrowserManager())
    bridge.setActiveTab(100)
  })

  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('passes the tokened endpoint only through env and never an inherited target', async () => {
    const spawns = recordSpawns(succeed)

    await bridge.snapshot()
    await bridge.exec('--cdp 4444 get title')

    const [reset, ...commands] = spawns
    expect(reset).toEqual({ args: ['--session', 'orca-tab-tab-1', 'close'], cdp: undefined })
    expect(commands.map(({ args }) => args[2])).toEqual(['snapshot', 'get'])
    for (const spawn of commands) {
      expect(spawn.cdp).toBe('ws://127.0.0.1:9222/token-0')
      expect(spawn.args).not.toContain('--cdp')
      expect(spawn.args.join(' ')).not.toContain('token-0')
    }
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
  })
})
