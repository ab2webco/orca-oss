import type { CanUseTool, SDKMessage } from '@anthropic-ai/claude-agent-sdk'
import { vi } from 'vitest'
import type {
  AgentSessionStatusEvent,
  AgentSessionStatusSummary
} from '../../../shared/agent-session/agent-session-wire'
import type { ClaudeSdkConnection } from '../../claude/claude-sdk-connection'
import { AgentSessionStatusFeed, type ReadClaudeTitle } from '../agent-session-status-feed'
import { AgentSessionTabInventory } from '../agent-session-tab-inventory'
import { ClaudeStructuredSession } from '../claude-structured-session'
import {
  ClaudeStructuredSessionRegistry,
  type ClaudeStructuredSessionContinuity
} from '../claude-structured-session-registry'

export function statusFeedHarness(readTitle: ReadClaudeTitle = async () => null) {
  let onMessage: (message: SDKMessage) => void = () => {}
  let canUseTool: CanUseTool | undefined
  const connection = {
    send: vi.fn(),
    sendContent: vi.fn(),
    control: { supportedModels: vi.fn(async () => []), interrupt: vi.fn(async () => undefined) },
    close: vi.fn(async () => ({ kind: 'closed' as const })),
    ended: new Promise(() => {})
  } as unknown as ClaudeSdkConnection
  const registry = new ClaudeStructuredSessionRegistry(
    (sessionId, _worktree, continuity) =>
      new ClaudeStructuredSession(sessionId, {
        ...continuity,
        open: async (launch, handlers) => {
          canUseTool = launch.options?.canUseTool
          onMessage = handlers.onMessage
          return connection
        },
        launch: async () => ({ cwd: '/repo/wt', env: {}, pathToClaudeCodeExecutable: 'claude' }),
        now: () => 5
      })
  )
  const tabs = new AgentSessionTabInventory()
  let clock = 100
  const feed = new AgentSessionStatusFeed(readTitle, registry, tabs, () => (clock += 1), 0)
  const events: AgentSessionStatusEvent[] = []
  const open = (sessionId: string, continuity?: ClaudeStructuredSessionContinuity) => {
    registry.create(sessionId, { id: 'r1::/repo/wt', path: '/repo/wt', repoId: 'r1' }, continuity)
    tabs.add({
      tabId: `tab-${sessionId}`,
      sessionId,
      worktreeId: 'r1::/repo/wt',
      worktreePath: '/repo/wt',
      repoId: 'r1',
      agent: 'claude',
      title: 'Claude Chat',
      createdAt: 1
    })
    return registry.get(sessionId)!
  }
  const statuses = () =>
    events.flatMap((event): AgentSessionStatusSummary[] =>
      event.type === 'status' ? [event.session] : []
    )
  return {
    registry,
    tabs,
    feed,
    events,
    open,
    statuses,
    latest: () => statuses().at(-1),
    deliver: (message: unknown) => onMessage(message as SDKMessage),
    canUseTool: () => canUseTool!
  }
}

export const send = (id: string, text: string) => ({
  clientMessageId: id,
  text,
  content: [{ type: 'text' as const, text }]
})

export const init = { type: 'system', subtype: 'init', session_id: 'claude-1', slash_commands: [] }
export const result = { type: 'result', subtype: 'success', is_error: false, duration_ms: 3 }
