import { structuredAgentSessionHostTabId } from '../../shared/agent-session/view/structured-agent-session-host-tab-id'
import {
  AGENT_SESSION_INITIAL_HISTORY_LIMIT,
  type AgentSessionAttachResult,
  type AgentSessionMutationResult
} from '../../shared/agent-session/agent-session-wire'
import { openCodexAppServerConnection } from '../codex/app-server/codex-app-server-connection'
import { done, refused, type Refused } from './agent-session-rpc-results'
import {
  DEFAULT_CODEX_SESSION_TAB_TITLE,
  type AgentSessionTabInventory
} from './agent-session-tab-inventory'
import { StructuredChatUnavailableError } from './claude-structured-launch'
import type { ClaudeStructuredSessionRegistry } from './claude-structured-session-registry'
import type { CodexSendBlock } from './codex-server-requests'
import {
  resolveCodexStructuredLaunch,
  type CodexStructuredWorktree
} from './codex-structured-launch'
import { CodexStructuredSession } from './codex-structured-session'

/** Saves Codex's thread and the name Codex gives it on the chat's tab, unless the person named it. */
function codexContinuity(tabs: AgentSessionTabInventory, sessionId: string) {
  return {
    onThread: (threadId: string) => tabs.update(sessionId, { providerSessionId: threadId }),
    onTitle: (title: string) => {
      if (tabs.record(sessionId)?.titleSource !== 'user') {
        tabs.update(sessionId, { title })
      }
    }
  }
}

/** A Codex chat for a worktree; its launch reads the account home and CLI at each open. */
export function makeCodexStructuredSession(
  sessionId: string,
  worktree: CodexStructuredWorktree,
  tabs: AgentSessionTabInventory,
  resumeFrom: string | null = null
): CodexStructuredSession {
  return new CodexStructuredSession(sessionId, {
    open: openCodexAppServerConnection,
    launch: () => resolveCodexStructuredLaunch(worktree),
    resumeFrom,
    followsAccountSelection: !worktree.codexAccountId,
    ...codexContinuity(tabs, sessionId)
  })
}

/** Turns a send's composer blocks into what a Codex turn takes. */
export function codexSendBlocks(blocks: readonly unknown[]): CodexSendBlock[] {
  return blocks.flatMap((block): CodexSendBlock[] => {
    const value = block as { type?: unknown; text?: unknown; path?: unknown; url?: unknown }
    if (value.type === 'text' && typeof value.text === 'string') {
      return [{ type: 'text', text: value.text }]
    }
    if (value.type === 'image-ref') {
      return [
        {
          type: 'image-ref',
          ...(typeof value.path === 'string' ? { path: value.path } : {}),
          ...(typeof value.url === 'string' ? { url: value.url } : {})
        }
      ]
    }
    return []
  })
}

/** agentSession.create for Codex: the pane's account (its pin, else the worktree's), a tab, and the first message. */
export async function createCodexChat(input: {
  registry: ClaudeStructuredSessionRegistry
  tabs: AgentSessionTabInventory
  sessionId: string
  tabId?: string
  worktree: { id: string; path: string; repoId: string; codexAccountId?: string | null }
  codexAccountId?: string | null
  firstMessage?: { clientMessageId: string; body: { blocks: readonly unknown[] } }
}): Promise<AgentSessionMutationResult<AgentSessionAttachResult> | Refused> {
  const { registry, tabs, sessionId, worktree } = input
  const codexAccountId = input.codexAccountId ?? worktree.codexAccountId ?? null
  const { session, created } = registry.createWith(
    sessionId,
    { id: worktree.id, path: worktree.path, repoId: worktree.repoId },
    () =>
      makeCodexStructuredSession(
        sessionId,
        { id: worktree.id, path: worktree.path, repoId: worktree.repoId, codexAccountId },
        tabs
      )
  )
  if (!(session instanceof CodexStructuredSession)) {
    return refused('This chat already runs another agent.')
  }
  if (created) {
    tabs.add({
      tabId: input.tabId ?? structuredAgentSessionHostTabId(sessionId),
      sessionId,
      worktreeId: worktree.id,
      worktreePath: worktree.path,
      repoId: worktree.repoId,
      codexAccountId,
      agent: 'codex',
      title: DEFAULT_CODEX_SESSION_TAB_TITLE,
      createdAt: Date.now()
    })
  }
  let firstMessage
  if (created && input.firstMessage) {
    try {
      firstMessage = await session.send({
        clientMessageId: input.firstMessage.clientMessageId,
        blocks: codexSendBlocks(input.firstMessage.body.blocks)
      })
    } catch (error) {
      tabs.remove(sessionId)
      await registry.close(sessionId)
      if (error instanceof StructuredChatUnavailableError) {
        return refused(error.message)
      }
      throw error
    }
  }
  return done(
    session,
    {
      sessionId,
      fence: session.fence,
      page: session.history({ direction: 'tail', limit: AGENT_SESSION_INITIAL_HISTORY_LIMIT }),
      unconfirmedClientMessageIds: [],
      ...(firstMessage ? { firstMessage } : {})
    },
    !created
  )
}

/** After the person switched Codex accounts: each chat on the selection moves to the new one. */
export async function releaseCodexChatsAfterAccountSwitch(
  registry: ClaudeStructuredSessionRegistry
): Promise<void> {
  await Promise.all(
    registry
      .list()
      .filter((session) => session instanceof CodexStructuredSession)
      .map((session) =>
        session.releaseForAccountSwitch().catch((error: unknown) => {
          console.warn('[codex-chat] an idle chat kept the previous account:', error)
        })
      )
  )
}
