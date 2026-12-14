import type { StructuredAgentCreateSupportReply } from '../../shared/agent-session/lifecycle/operations/structured-agent-create-support-reply'
import { CreateSupportParams } from '../../shared/rpc-contract/structured-agent-session/structured-agent-session-core-params'
import { defineMethod, type RpcAnyMethod } from '../runtime/rpc/core'
import {
  agentSessionAdapterServices,
  resolveClaudeCliPath,
  type AgentSessionAdapterServices
} from './claude-structured-launch'

/**
 * Upstream's launch asks this before opening a chat and reads method_not_found as a decline, so
 * the answer mirrors what agentSession.create would do: Claude in a local worktree whose CLI exists.
 */
export function agentSessionCreateSupportMethod(
  adapter: () => AgentSessionAdapterServices = agentSessionAdapterServices,
  pathValue: () => string | undefined = () => process.env.PATH
): RpcAnyMethod {
  return defineMethod({
    name: 'agentSession.createSupport',
    params: CreateSupportParams,
    handler: async (params, { runtime }): Promise<StructuredAgentCreateSupportReply> => {
      // Why resumeFrom declines: turning a running terminal into a chat is the bridge's job, not create's.
      if (params.agent !== 'claude' || params.resumeFrom) {
        return { supported: false, reason: 'agent' }
      }
      const worktree = await runtime.showManagedWorktree(params.worktree)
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
