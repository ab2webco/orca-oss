import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { prepareClaudeChatTerminalResume } from './claude-chat-terminal-resume'
import type { ClaudeStructuredSession } from './claude-structured-session'
import { ClaudeStructuredSessionRegistry } from './claude-structured-session-registry'

vi.mock('../claude/claude-sdk-connection', () => ({ openClaudeSdkConnection: vi.fn() }))
vi.mock('./claude-structured-launch', () => ({ resolveClaudeStructuredLaunch: vi.fn() }))
vi.mock('../claude-accounts/shared-transcript-store', () => ({
  getSharedClaudeTranscriptsRoot: () => '/nowhere'
}))

const CLAUDE_ID = '11111111-2222-4333-8444-555555555555'
const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

function sharedStore(withTranscript: boolean): string {
  const root = mkdtempSync(join(tmpdir(), 'orca-shared-transcripts-'))
  roots.push(root)
  mkdirSync(join(root, '-other-project'))
  mkdirSync(join(root, '-repo-wt'))
  if (withTranscript) {
    writeFileSync(join(root, '-repo-wt', `${CLAUDE_ID}.jsonl`), '{"type":"user"}\n')
  }
  return root
}

function registryWith(claudeAccountId: string | null, claudeSessionId: string | null = CLAUDE_ID) {
  const registry = new ClaudeStructuredSessionRegistry(
    () => ({ claudeSessionId, close: async () => {} }) as unknown as ClaudeStructuredSession
  )
  registry.create('chat-0001', {
    id: 'r1::/repo/wt',
    path: '/repo/wt',
    repoId: 'r1',
    claudeAccountId
  })
  return registry
}

const args = (workspaceId = 'r1::/repo/wt') => ({
  sourceChat: { sessionId: 'chat-0001', workspaceId },
  fork: true as const
})

describe('prepareClaudeChatTerminalResume', () => {
  it("forks the chat's conversation in a terminal under the account its pane runs as", async () => {
    const root = sharedStore(true)

    const result = await prepareClaudeChatTerminalResume(args(), {
      registry: registryWith('acct-1'),
      transcriptsRoot: () => root,
      hasClaudeManagedAccount: (id) => id === 'acct-1'
    })

    expect(result).toEqual({
      useRealCodexHome: false,
      claudeUniverse: { kind: 'managed-account', accountId: 'acct-1' },
      cliForkSource: {
        agent: 'claude',
        sourceAgent: 'claude',
        sessionId: CLAUDE_ID,
        filePath: join(root, '-repo-wt', `${CLAUDE_ID}.jsonl`),
        cwd: '/repo/wt',
        codexHome: null,
        executionHostPlatform: process.platform
      }
    })
  })

  it('uses the shared home for an unpinned pane, and names an account that is gone', async () => {
    const root = sharedStore(true)
    const prepare = (accountId: string | null) =>
      prepareClaudeChatTerminalResume(args(), {
        registry: registryWith(accountId),
        transcriptsRoot: () => root,
        hasClaudeManagedAccount: () => false
      })

    expect((await prepare(null)).claudeUniverse).toEqual({ kind: 'shared-home' })
    expect((await prepare('acct-gone')).claudeUniverse).toEqual({
      kind: 'missing-account',
      accountId: 'acct-gone'
    })
  })

  it('refuses a chat that is not here, moved workspace, or has saved nothing yet', async () => {
    const deps = (registry: ClaudeStructuredSessionRegistry, withTranscript = true) => ({
      registry,
      transcriptsRoot: () => sharedStore(withTranscript),
      hasClaudeManagedAccount: () => true
    })

    await expect(
      prepareClaudeChatTerminalResume(
        { ...args(), sourceChat: { sessionId: 'chat-9999', workspaceId: 'r1::/repo/wt' } },
        deps(registryWith(null))
      )
    ).rejects.toThrow('no saved conversation available on this host')
    await expect(
      prepareClaudeChatTerminalResume(args('r1::/repo/other'), deps(registryWith(null)))
    ).rejects.toThrow('no saved conversation available on this host')
    await expect(
      prepareClaudeChatTerminalResume(args(), deps(registryWith(null), false))
    ).rejects.toThrow('no saved conversation to copy')
    await expect(
      prepareClaudeChatTerminalResume(args(), deps(registryWith(null, null)))
    ).rejects.toThrow('no saved conversation to copy')
    await expect(
      prepareClaudeChatTerminalResume(
        { ...args(), executionHostId: 'runtime:env-1' },
        deps(registryWith(null))
      )
    ).rejects.toThrow('no saved conversation available on this host')
  })

  // ORCA-1775: a chat restored after a restart has no Claude id until its next turn.
  it('forks a restored chat from its saved record before it takes a turn', async () => {
    const root = sharedStore(true)
    const saved = (agent: 'claude' | 'codex') => ({
      record: (sessionId: string) =>
        sessionId === 'chat-0001'
          ? {
              tabId: 'chat-chat-0001',
              sessionId,
              worktreeId: 'r1::/repo/wt',
              worktreePath: '/repo/wt',
              repoId: 'r1',
              claudeAccountId: 'acct-1',
              agent,
              title: 'Claude Chat',
              createdAt: 0,
              providerSessionId: CLAUDE_ID
            }
          : undefined
    })
    const prepare = (registry: ClaudeStructuredSessionRegistry, agent: 'claude' | 'codex') =>
      prepareClaudeChatTerminalResume(args(), {
        registry,
        tabs: saved(agent),
        transcriptsRoot: () => root,
        hasClaudeManagedAccount: () => true
      })

    const resumed = await prepare(registryWith('acct-1', null), 'claude')
    expect(resumed.cliForkSource?.sessionId).toBe(CLAUDE_ID)
    const notOpenYet = await prepare(new ClaudeStructuredSessionRegistry(), 'claude')
    expect(notOpenYet.cliForkSource).toMatchObject({ sessionId: CLAUDE_ID, cwd: '/repo/wt' })
    expect(notOpenYet.claudeUniverse).toEqual({ kind: 'managed-account', accountId: 'acct-1' })
    await expect(prepare(new ClaudeStructuredSessionRegistry(), 'codex')).rejects.toThrow(
      'no saved conversation available on this host'
    )
  })
})
