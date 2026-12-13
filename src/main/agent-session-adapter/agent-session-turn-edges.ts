import { workspaceKindForWorktreeId } from '../../shared/agent-launch/contracts/workspace-launch-kind'
import type { AgentJournalCursor } from '../../shared/agent-session/journal/agent-session-journal-identity'
import type { AgentJournalRenderItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionExecutionLocation } from '../../shared/agent-session/lifecycle/agent-session-record'
import type { AgentSessionTurnCompletionEvent } from '../../shared/agent-session/view/agent-session-turn-completion-wire'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'

export type PendingPromptKind = 'approval' | 'question'

export type TurnEdgeEvent = Exclude<AgentSessionTurnCompletionEvent, { type: 'end' }>

export function localChatScope(worktreeId: string): AgentSessionExecutionLocation {
  return {
    executionHostId: LOCAL_EXECUTION_HOST_ID,
    wslDistro: null,
    workspaceId: worktreeId,
    workspaceKind: workspaceKindForWorktreeId(worktreeId) === 'folder' ? 'folder' : 'git-worktree'
  }
}

function asksOnlyQuestions(pending: ReadonlyMap<string, PendingPromptKind>): boolean {
  return pending.size > 0 && [...pending.values()].every((kind) => kind === 'question')
}

/**
 * The live edges one journal batch carries: a turn that was running and has ended with a verdict,
 * and a prompt that newly waits on the person. A turn first seen already ended (a restored
 * conversation, a snapshot) is not an edge.
 */
export function turnEdges(input: {
  sessionId: string
  scope: AgentSessionExecutionLocation
  cursor: AgentJournalCursor
  items: readonly AgentJournalRenderItem[]
  runningBefore: ReadonlySet<string>
  pendingBefore: ReadonlyMap<string, PendingPromptKind>
  pendingAfter: ReadonlyMap<string, PendingPromptKind>
  now: number
}): TurnEdgeEvent[] {
  const edges: TurnEdgeEvent[] = []
  const { sessionId, scope, cursor: journalCursor, pendingAfter } = input
  for (const item of input.items) {
    const body = item.body
    if (
      body.kind === 'turn' &&
      body.state !== 'running' &&
      body.outcome &&
      input.runningBefore.has(item.itemId)
    ) {
      edges.push({
        type: 'completion',
        completion: {
          journalCursor,
          scope,
          sessionId,
          turnId: body.turnId,
          outcome: body.outcome,
          completedAt: body.completedAt ?? input.now,
          ...(pendingAfter.size > 0 ? { awaitingUser: true as const } : {}),
          ...(asksOnlyQuestions(pendingAfter) ? { asksOnlyQuestions: true as const } : {})
        }
      })
    } else if (pendingAfter.has(item.itemId) && !input.pendingBefore.has(item.itemId)) {
      edges.push({
        type: 'prompt',
        prompt: {
          journalCursor,
          scope,
          sessionId,
          promptId: item.itemId,
          raisedAt: input.now,
          ...(asksOnlyQuestions(pendingAfter) ? { asksOnlyQuestions: true as const } : {})
        }
      })
    }
  }
  return edges
}
