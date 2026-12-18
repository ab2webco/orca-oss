import type { SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClaudeSdkConnectionLaunch } from '../claude/claude-sdk-connection'
import type { RpcAnyMethod, RpcContext } from '../runtime/rpc/core'
import { agentSessionRpcMethods } from './agent-session-rpc-methods'
import { restoreSavedChats } from './agent-session-saved-chats'
import { AgentSessionTabInventory, type AgentSessionTabRecord } from './agent-session-tab-inventory'
import { ClaudeStructuredSessionRegistry } from './claude-structured-session-registry'
import {
  attachAgentSessionAdapterServices,
  type AgentSessionAdapterServices
} from './claude-structured-launch'
import type * as ClaudeStructuredLaunchModule from './claude-structured-launch'
import type * as SharedTranscriptStoreModule from '../claude-accounts/shared-transcript-store'

const store = vi.hoisted(() => ({ root: '' }))

vi.mock('../claude-accounts/shared-transcript-store', async (importOriginal) => ({
  ...(await importOriginal<typeof SharedTranscriptStoreModule>()),
  getSharedClaudeTranscriptsRoot: () => store.root
}))

const sdk = vi.hoisted(() => ({
  launches: [] as ClaudeSdkConnectionLaunch[],
  deliver: (_message: unknown): void => {},
  failOpen: false,
  refuseLaunch: false
}))

vi.mock('../claude/claude-sdk-connection', () => ({
  openClaudeSdkConnection: vi.fn(
    async (
      launch: ClaudeSdkConnectionLaunch,
      handlers: { onMessage: (message: SDKMessage) => void }
    ) => {
      if (sdk.failOpen) {
        throw new Error('spawn failed')
      }
      sdk.launches.push(launch)
      sdk.deliver = (message) => handlers.onMessage(message as SDKMessage)
      return {
        send: vi.fn(),
        sendContent: vi.fn(),
        control: {
          supportedModels: vi.fn(async () => []),
          setModel: vi.fn(async () => {}),
          applyFlagSettings: vi.fn(async () => {})
        },
        close: vi.fn(async () => ({ kind: 'closed' })),
        ended: new Promise(() => {})
      }
    }
  )
}))

vi.mock('./claude-structured-launch', async (importOriginal) => ({
  ...(await importOriginal<typeof ClaudeStructuredLaunchModule>()),
  resolveClaudeStructuredLaunch: vi.fn(async (worktree: { path: string }) => {
    if (sdk.refuseLaunch) {
      const { StructuredChatUnavailableError } = await import('./claude-structured-launch')
      throw new StructuredChatUnavailableError('Claude Code was not found on PATH.')
    }
    return { cwd: worktree.path, env: {}, pathToClaudeCodeExecutable: 'claude', options: {} }
  })
}))

const envelope = (sessionId: string) => ({
  sessionId,
  clientOperationId: `op-${sessionId}`,
  expectedRuntimeFence: null,
  payloadFingerprint: 'a'.repeat(64)
})

function harness() {
  const registry = new ClaudeStructuredSessionRegistry()
  const tabs = new AgentSessionTabInventory()
  const methods = agentSessionRpcMethods(registry, tabs)
  const runtime = {
    showManagedWorktree: vi.fn(async () => ({
      id: 'r1::/repo/wt',
      path: '/repo/wt',
      repoId: 'r1',
      claudeAccountId: 'pinned'
    }))
  }
  const call = (name: string, params: Record<string, unknown>) => {
    const target = methods.find((candidate) => candidate.name === name) as RpcAnyMethod
    return target.handler(
      target.params!.parse(params),
      { runtime } as unknown as RpcContext,
      () => {}
    )
  }
  const create = (sessionId: string, extra: Record<string, unknown> = {}) =>
    call('agentSession.create', {
      envelope: envelope(sessionId),
      worktree: 'id:r1::/repo/wt',
      agent: 'claude',
      ...extra
    })
  return { registry, tabs, call, create }
}

const savedChat: AgentSessionTabRecord = {
  tabId: 'tab-b',
  sessionId: 'chat-0005',
  worktreeId: 'r1::/repo/wt',
  worktreePath: '/repo/wt',
  repoId: 'r1',
  claudeAccountId: 'pane-account',
  agent: 'claude',
  title: 'Claude Chat',
  createdAt: 1,
  providerSessionId: 'claude-88'
}

const firstMessage = {
  clientMessageId: 'm1',
  body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'hi' }] }
}

describe('host-owned chat tabs', () => {
  it('lists a created chat under the tab id its window chose, and forgets it on close', async () => {
    const h = harness()
    await h.create('chat-0001', { tabId: 'tab-a', claudeAccountId: 'pane-account' })
    await h.create('chat-0002')

    expect(h.tabs.record('chat-0001')).toMatchObject({
      tabId: 'tab-a',
      worktreeId: 'r1::/repo/wt',
      worktreePath: '/repo/wt',
      repoId: 'r1',
      claudeAccountId: 'pane-account'
    })
    expect(h.tabs.record('chat-0002')?.tabId).toBe('agent-session:chat-0002')

    await expect(h.call('agentSession.close', { sessionId: 'chat-0001' })).resolves.toEqual({
      closed: true
    })
    expect(h.tabs.record('chat-0001')).toBeUndefined()
  })

  it('does not list a chat whose first message could not start Claude', async () => {
    const h = harness()
    sdk.failOpen = true
    try {
      await expect(h.create('chat-0003', { firstMessage })).rejects.toThrow('spawn failed')
    } finally {
      sdk.failOpen = false
    }
    expect(h.tabs.record('chat-0003')).toBeUndefined()
  })

  it('refuses in words, and lists nothing, when Claude cannot start for the first message', async () => {
    const h = harness()
    sdk.refuseLaunch = true
    try {
      await expect(h.create('chat-0006', { firstMessage })).resolves.toMatchObject({
        ok: false,
        refusal: { message: 'Claude Code was not found on PATH.' }
      })
    } finally {
      sdk.refuseLaunch = false
    }
    expect(h.tabs.record('chat-0006')).toBeUndefined()
    expect(h.registry.get('chat-0006')).toBeUndefined()
  })

  it("saves Claude's conversation id once it starts, for the next run", async () => {
    const h = harness()
    await h.create('chat-0004', { firstMessage })
    sdk.deliver({ type: 'system', subtype: 'init', session_id: 'claude-77', slash_commands: [] })

    expect(h.tabs.record('chat-0004')?.providerSessionId).toBe('claude-77')
  })

  it("brings back a saved chat after a restart, held, and resumes Claude's conversation on its next turn", async () => {
    const tabs = new AgentSessionTabInventory()
    tabs.attachPersistence({ read: () => JSON.stringify([savedChat]), write: () => {} })
    const registry = new ClaudeStructuredSessionRegistry()

    restoreSavedChats(tabs, registry, async () => [])
    expect(registry.holdsSessions()).toBe(true)
    expect(registry.worktreeOf('chat-0005')).toMatchObject({ claudeAccountId: 'pane-account' })
    expect(sdk.launches.some((launch) => launch.options?.resume === 'claude-88')).toBe(false)

    await registry.get('chat-0005')!.send({
      clientMessageId: 'm2',
      text: 'again',
      content: [{ type: 'text', text: 'again' }]
    })
    expect(sdk.launches.at(-1)?.options).toMatchObject({ resume: 'claude-88' })
    sdk.deliver({ type: 'system', subtype: 'init', session_id: 'claude-99', slash_commands: [] })
    expect(tabs.record('chat-0005')?.providerSessionId).toBe('claude-99')
  })

  it('shows a restored chat its saved conversation before its next turn', async () => {
    const tabs = new AgentSessionTabInventory()
    tabs.attachPersistence({
      read: () => JSON.stringify([{ ...savedChat, sessionId: 'chat-0007' }]),
      write: () => {}
    })
    const registry = new ClaudeStructuredSessionRegistry()
    const read = vi.fn(async () => [
      { type: 'user', uuid: 'u1', message: { role: 'user', content: 'before restart' } },
      {
        type: 'assistant',
        uuid: 'a1',
        parentUuid: 'u1',
        message: { role: 'assistant', content: [{ type: 'text', text: 'saved answer' }] }
      }
    ])

    restoreSavedChats(tabs, registry, read)
    await vi.waitFor(() =>
      expect(
        registry.get('chat-0007')!.history({ direction: 'tail', limit: 10 }).items
      ).toHaveLength(3)
    )

    expect(read).toHaveBeenCalledWith('claude-88', 'pane-account')
    const bodies = registry.get('chat-0007')!.history({ direction: 'tail', limit: 10 }).items
    expect(bodies.map((item) => item.body)).toEqual([
      expect.objectContaining({ kind: 'turn', state: 'completed' }),
      expect.objectContaining({ role: 'user', blocks: [{ type: 'text', text: 'before restart' }] }),
      expect.objectContaining({
        role: 'assistant',
        blocks: [{ type: 'text', text: 'saved answer' }]
      })
    ])
  })

  describe('reading a restored chat from disk', () => {
    let dir = ''
    afterEach(() => {
      attachAgentSessionAdapterServices(null)
      rmSync(dir, { recursive: true, force: true })
    })

    const savedTurn = [
      { type: 'user', uuid: 'u1', message: { role: 'user', content: 'before restart' } },
      {
        type: 'assistant',
        uuid: 'a1',
        parentUuid: 'u1',
        message: { role: 'assistant', content: [{ type: 'text', text: 'saved answer' }] }
      }
    ]
    const writeTranscript = (projectsRoot: string, claudeSessionId: string) => {
      mkdirSync(join(projectsRoot, '-repo-wt'), { recursive: true })
      writeFileSync(
        join(projectsRoot, '-repo-wt', `${claudeSessionId}.jsonl`),
        savedTurn.map((record) => JSON.stringify(record)).join('\n')
      )
    }
    const restore = (sessionId: string, claudeConfigDir: (id: string | null) => string | null) => {
      attachAgentSessionAdapterServices({
        prepareClaudeAuth: vi.fn(),
        repoConnectionId: () => null,
        claudeCommandOverride: () => null,
        userDataPath: () => null,
        claudeConfigDir
      } as AgentSessionAdapterServices)
      const tabs = new AgentSessionTabInventory()
      tabs.attachPersistence({
        read: () => JSON.stringify([{ ...savedChat, sessionId }]),
        write: () => {}
      })
      const registry = new ClaudeStructuredSessionRegistry()
      restoreSavedChats(tabs, registry)
      return registry
    }
    const shownTexts = (registry: ClaudeStructuredSessionRegistry, sessionId: string) =>
      registry
        .get(sessionId)!
        .history({ direction: 'tail', limit: 10 })
        .items.flatMap((item) =>
          'blocks' in item.body
            ? item.body.blocks.flatMap((block) => (block.type === 'text' ? [block.text] : []))
            : []
        )

    it("shows a chat whose account's projects folder links somewhere other than the shared store", async () => {
      dir = mkdtempSync(join(tmpdir(), 'orca-saved-chat-'))
      store.root = join(dir, 'store', 'projects')
      mkdirSync(store.root, { recursive: true })
      const elsewhere = join(dir, 'elsewhere')
      writeTranscript(elsewhere, 'claude-88')
      const accountDir = join(dir, 'vault', 'auth')
      mkdirSync(accountDir, { recursive: true })
      symlinkSync(
        elsewhere,
        join(accountDir, 'projects'),
        process.platform === 'win32' ? 'junction' : 'dir'
      )

      const registry = restore('chat-0011', (id) => (id === 'pane-account' ? accountDir : null))

      await vi.waitFor(() =>
        expect(shownTexts(registry, 'chat-0011')).toEqual(['before restart', 'saved answer'])
      )
    })

    it('reads a chat the shared store holds from there, without asking for its account folder', async () => {
      dir = mkdtempSync(join(tmpdir(), 'orca-saved-chat-'))
      store.root = join(dir, 'store', 'projects')
      writeTranscript(store.root, 'claude-88')
      const claudeConfigDir = vi.fn(() => null)

      const registry = restore('chat-0012', claudeConfigDir)

      await vi.waitFor(() =>
        expect(shownTexts(registry, 'chat-0012')).toEqual(['before restart', 'saved answer'])
      )
      expect(claudeConfigDir).not.toHaveBeenCalled()
    })
  })

  it("keeps a chat's model, effort and Fast picks across a restart", async () => {
    const h = harness()
    let saved = '[]'
    h.tabs.attachPersistence({ read: () => null, write: (contents) => (saved = contents) })
    await h.create('chat-0009', { firstMessage })
    sdk.deliver({ type: 'system', subtype: 'init', session_id: 'claude-55', slash_commands: [] })
    const pick = (key: string, value: string) =>
      h.call('agentSession.setOption', {
        envelope: { ...envelope('chat-0009'), clientOperationId: `op-${key}` },
        key,
        value
      })
    await pick('model', 'claude-opus-5-5')
    await pick('effort', 'low')
    await pick('fastMode', 'true')

    const tabs = new AgentSessionTabInventory()
    tabs.attachPersistence({ read: () => saved, write: () => {} })
    const registry = new ClaudeStructuredSessionRegistry()
    restoreSavedChats(tabs, registry, async () => [])
    const restored = registry.get('chat-0009')!

    expect(restored.readOptions().current).toMatchObject({
      model: 'claude-opus-5-5',
      effort: 'low',
      fastMode: true
    })
    await restored.send({
      clientMessageId: 'm9',
      text: 'again',
      content: [{ type: 'text', text: 'again' }]
    })
    expect(sdk.launches.at(-1)?.options).toMatchObject({
      resume: 'claude-55',
      model: 'claude-opus-5-5',
      effort: 'low',
      settings: { fastMode: true }
    })
  })

  it('reads a restored chat as started, so a pick made before its next turn reaches the host', async () => {
    let saved = ''
    const tabs = new AgentSessionTabInventory()
    tabs.attachPersistence({
      read: () => JSON.stringify([{ ...savedChat, sessionId: 'chat-0010' }]),
      write: (contents) => (saved = contents)
    })
    const registry = new ClaudeStructuredSessionRegistry()
    restoreSavedChats(tabs, registry, async () => [])
    const restored = registry.get('chat-0010')!

    expect(restored.readOptions().sessionNeverStarted).toBe(false)
    // Why the page: the window takes a chat's fence from its first page, and holds picks until then.
    expect(restored.history({ direction: 'tail', limit: 10 }).fence).toBe(restored.fence)
    await restored.setOption('fastMode', 'true')
    expect(JSON.parse(saved)[0].picks).toEqual({ fastMode: 'true' })
  })

  it('does not write the saved conversation under a turn that started while it was read', async () => {
    const tabs = new AgentSessionTabInventory()
    tabs.attachPersistence({
      read: () => JSON.stringify([{ ...savedChat, sessionId: 'chat-0008' }]),
      write: () => {}
    })
    const registry = new ClaudeStructuredSessionRegistry()
    let finishRead: (records: Record<string, unknown>[]) => void = () => {}
    const read = () => new Promise<Record<string, unknown>[]>((resolve) => (finishRead = resolve))

    restoreSavedChats(tabs, registry, read)
    await registry.get('chat-0008')!.send({
      clientMessageId: 'm3',
      text: 'new',
      content: [{ type: 'text', text: 'new' }]
    })
    finishRead([{ type: 'user', uuid: 'u1', message: { role: 'user', content: 'old' } }])
    await new Promise((resolve) => setTimeout(resolve, 0))

    const items = registry.get('chat-0008')!.history({ direction: 'tail', limit: 10 }).items
    expect(items.some((item) => item.itemId === 'u1')).toBe(false)
  })
})
