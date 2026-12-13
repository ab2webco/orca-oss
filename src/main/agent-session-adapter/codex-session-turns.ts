import type { AgentChatPermissionMode } from '../../shared/agent-launch/permissions/agent-chat-permission-mode'
import { readCodexTurnId } from '../codex/app-server/codex-structured-thread-facts'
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
  permissionMode: AgentChatPermissionMode
  turnOptions: CodexTurnOptions
  reported: { model?: string; effort?: string | null }
  now: () => number
}): Promise<CodexTurnOptions> {
  const { thread, echoes, clientMessageId } = input
  const threadId = thread.threadId
  const turnInput = codexTurnInput(input.blocks)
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
      } catch {
        // The turn ended between the read and the steer; a start opens the next one.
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
