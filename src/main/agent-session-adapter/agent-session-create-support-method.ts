import type { StructuredAgentCreateSupportReply } from '../../shared/agent-session/lifecycle/operations/structured-agent-create-support-reply'
import { CreateSupportParams } from '../../shared/rpc-contract/structured-agent-session/structured-agent-session-core-params'
import { defineMethod, type RpcAnyMethod } from '../runtime/rpc/core'
import {
  agentSessionAdapterServices,
  resolveClaudeCliPath,
  type AgentSessionAdapterServices
} from './claude-structured-launch'
import {
  codexChatRefusal,
  codexChatServices,
  type CodexChatServices
} from './codex-structured-launch'

/**
 * Upstream's launch asks this before opening a chat and reads method_not_found as a decline, so
 * the answer mirrors what agentSession.create would do: Claude or Codex in a local worktree whose
 * CLI exists; an SSH or WSL Codex worktree keeps its terminal.
 */
export function agentSessionCreateSupportMethod(
  adapter: () => AgentSessionAdapterServices = agentSessionAdapterServices,
  pathValue: () => string | undefined = () => process.env.PATH,
  codexServices: () => CodexChatServices = codexChatServices
): RpcAnyMethod {
  return defineMethod({
    name: 'agentSession.createSupport',
    params: CreateSupportParams,
    handler: async (params, { runtime }): Promise<StructuredAgentCreateSupportReply> => {
      // Why resumeFrom declines: turning a running terminal into a chat is the bridge's job, not create's.
      if ((params.agent !== 'claude' && params.agent !== 'codex') || params.resumeFrom) {
        return { supported: false, reason: 'agent' }
      }
      const worktree = await runtime.showManagedWorktree(params.worktree)
      if (params.agent === 'codex') {
        const refusal = codexChatRefusal(worktree, codexServices(), pathValue())
        return refusal ? { supported: false, reason: refusal.reason } : { supported: true }
      }
      const services = adapter()
      if (services.repoConnectionId(worktree.repoId)) {
        return { supported: false, reason: 'remote' }
      }
      if (!resolveClaudeCliPath(services.claudeCommandOverride(), pathValue())) {
        return { supported: false, reason: 'chat-program' }
      }
      return { supported: true }
    }
  })
}
