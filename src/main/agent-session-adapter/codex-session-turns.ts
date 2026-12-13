import { createHash } from 'node:crypto'
import { agentJournalSubmissionKey } from '../../shared/agent-session/journal/agent-session-journal-item-key'
import {
  AGENT_JOURNAL_THREAD_SCOPE,
  type AgentJournalSkillRef,
  type AgentJournalSubmission
} from '../../shared/agent-session/journal/agent-session-journal-types'
import type { ProjectedJournalRow } from './claude-sdk-journal-projection'
import type { AgentChatPermissionMode } from '../../shared/agent-launch/permissions/agent-chat-permission-mode'
import { readCodexTurnId } from '../codex/app-server/codex-structured-thread-facts'
import { readRecord } from '../codex/app-server/codex-item-field-readers'
import { isCodexAppServerRequestError } from '../codex/app-server/codex-app-server-request-error'
import type { CodexDispatchEchoes } from '../codex/structured/turns/codex-structured-dispatch-echo'
import { codexTurnInput, codexTurnPermission, type CodexSendBlock } from './codex-server-requests'
import type { CodexThreadConnection } from './codex-thread-connection'

export type CodexTurnOptions = { model?: string; effort?: string }

/**
 * One send as upstream's turn start writes it: into the running turn with `turn/steer`, else as a
 * `turn/start` carrying the chat's permission, model and effort. The dispatch echoes are armed
 * before the write so Codex's echo of the message ties back to this send.
 * Returns the model and effort the turn ran with.
 */
export async function sendCodexTurn(input: {
  thread: CodexThreadConnection
  echoes: CodexDispatchEchoes
  clientMessageId: string
  blocks: readonly CodexSendBlock[]
  skills: readonly AgentJournalSkillRef[]
  permissionMode: AgentChatPermissionMode
  turnOptions: CodexTurnOptions
  reported: { model?: string; effort?: string | null }
  now: () => number
}): Promise<CodexTurnOptions> {
  const { thread, echoes, clientMessageId } = input
  const threadId = thread.threadId
  const turnInput = codexTurnInput(input.blocks, input.skills)
  echoes.arm(clientMessageId, input.now())
  const running = thread.runningTurnId
  try {
    if (running) {
      echoes.expect(clientMessageId, threadId, 'steer', running)
      try {
        const reply = await thread.connection.request('turn/steer', {
          threadId,
          expectedTurnId: running,
          clientUserMessageId: clientMessageId,
          input: turnInput
        })
        const turnId = readCodexTurnId(reply) ?? running
        echoes.bindTurn(clientMessageId, threadId, turnId, 'steer', echoes.tick())
        // Why: a steer carries no overrides; they wait for the next start.
        return {}
      } catch (error) {
        // The turn ended between the read and the steer, or it is a compaction Codex will not
        // steer and refuses turn/start for until it ends (upstream v1.4.309): a start follows.
        if (isCompactionRefusal(error)) {
          await thread.waitForTurnEnd(running)
        }
      }
    }
    echoes.expect(clientMessageId, threadId, 'start', undefined, [...thread.activeTurnIds])
    const model = input.turnOptions.model ?? input.reported.model
    const effort = input.turnOptions.effort ?? input.reported.effort ?? null
    let answeredAt: number | undefined
    const reply = await thread.connection.request(
      'turn/start',
      {
        threadId,
        clientUserMessageId: clientMessageId,
        input: turnInput,
        ...codexTurnPermission(input.permissionMode),
        ...input.turnOptions,
        collaborationMode: {
          mode: 'default',
          settings: {
            ...(model ? { model } : {}),
            reasoning_effort: effort,
            developer_instructions: null
          }
        }
      },
      {
        onReply: (result) => {
          const turnId = readCodexTurnId(result)
          if (turnId) {
            echoes.repliedTurn(clientMessageId, threadId, turnId)
          }
          answeredAt = echoes.tick()
        }
      }
    )
    const turnId = readCodexTurnId(reply)
    if (turnId) {
      echoes.bindTurn(clientMessageId, threadId, turnId, 'start', answeredAt)
    } else {
      echoes.answered(clientMessageId, answeredAt ?? echoes.tick())
    }
    return input.turnOptions
  } catch (error) {
    echoes.disarm(clientMessageId)
    throw error
  }
}

function isCompactionRefusal(error: unknown): boolean {
  if (!isCodexAppServerRequestError(error)) {
    return false
  }
  const info = readRecord(readRecord(error.data).codexErrorInfo)
  return readRecord(info.activeTurnNotSteerable).turnKind === 'compact'
}

/** A send as the journal keeps it: the accepted submission and the person's own message row. */
export function codexSendRecords(
  clientMessageId: string,
  blocks: readonly CodexSendBlock[],
  fence: number,
  now: number,
  skills: readonly AgentJournalSkillRef[] = []
): { submission: AgentJournalSubmission; userRow: ProjectedJournalRow } {
  return {
    submission: {
      clientMessageId,
      fence,
      payloadFingerprint: createHash('sha256').update(JSON.stringify(blocks)).digest('hex'),
      dispatchState: 'accepted',
      providerItemId: null,
      reason: null,
      submittedAt: now,
      resolvedAt: now
    },
    // Why the host writes it: upstream's translator leaves the live user message to the submission.
    userRow: {
      itemId: agentJournalSubmissionKey(clientMessageId),
      body: {
        kind: 'message',
        role: 'user',
        blocks: [...blocks],
        ...(skills.length > 0 ? { skills: [...skills] } : {})
      },
      turnScope: AGENT_JOURNAL_THREAD_SCOPE
    }
  }
}
