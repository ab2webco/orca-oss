import { describe, expect, it, vi } from 'vitest'
import type { ClaudeSdkConnection } from '../claude/claude-sdk-connection'
import type { RpcAnyMethod, RpcContext } from '../runtime/rpc/core'
import { agentSessionRpcMethods } from './agent-session-rpc-methods'
import {
  resolveClaudeStructuredLaunch,
  StructuredChatUnavailableError,
  type ClaudeStructuredWorktree
} from './claude-structured-launch'
import { ClaudeStructuredSession } from './claude-structured-session'
import { ClaudeStructuredSessionRegistry } from './claude-structured-session-registry'

function harness() {
  const made: ClaudeStructuredWorktree[] = []
  const registry = new ClaudeStructuredSessionRegistry((sessionId, worktree) => {
    made.push(worktree)
    return new ClaudeStructuredSession(sessionId, {
      launch: async () => ({ cwd: '/w', env: {}, pathToClaudeCodeExecutable: 'claude' }),
      open: async () => ({}) as unknown as ClaudeSdkConnection
    })
  })
  const create = agentSessionRpcMethods(registry).find(
    (method) => method.name === 'agentSession.create'
  ) as RpcAnyMethod
  const runtime = {
    showManagedWorktree: vi.fn(async () => ({
      path: '/repo/wt',
      repoId: 'r1',
      claudeAccountId: 'pinned'
    }))
  }
  const call = (sessionId: string, extra: Record<string, unknown>) =>
    create.handler(
      create.params!.parse({
        envelope: {
          sessionId,
          clientOperationId: `op-${sessionId}`,
          expectedRuntimeFence: null,
          payloadFingerprint: 'a'.repeat(64)
        },
        worktree: 'id:r1::/repo/wt',
        agent: 'claude',
        ...extra
      }),
      { runtime } as unknown as RpcContext,
      () => {}
    )
  return { made, call }
}

describe('agentSession.create and the Claude account', () => {
  it("runs the chat under the account its caller names, else the worktree's pin", async () => {
    const h = harness()
    await h.call('chat-0001', { claudeAccountId: 'pane-account', codexAccountId: 'later' })
    await h.call('chat-0002', {})

    expect(h.made.map((worktree) => worktree.claudeAccountId)).toEqual(['pane-account', 'pinned'])
  })

  it('still refuses a field neither upstream nor we define', () => {
    expect(() => harness().call('chat-0003', { accountEmail: 'x' })).toThrow()
  })

  it('turns an account Claude cannot run under into words the tab shows', async () => {
    const launch = resolveClaudeStructuredLaunch(
      { path: '/repo/wt', repoId: 'r1', claudeAccountId: 'gone' },
      {
        prepareClaudeAuth: vi.fn(async () => {
          throw new Error('The Claude account assigned to this worktree is unavailable.')
        }),
        repoConnectionId: () => null,
        claudeCommandOverride: () => null,
        userDataPath: () => null,
        claudeConfigDir: () => null
      },
      {}
    )
    await expect(launch).rejects.toBeInstanceOf(StructuredChatUnavailableError)
    await expect(launch).rejects.toThrow(
      'The Claude account assigned to this worktree is unavailable.'
    )
  })
})
