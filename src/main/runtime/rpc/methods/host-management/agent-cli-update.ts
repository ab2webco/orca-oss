// Updates for the user's own agent CLIs, checked and run on the host they are installed on.
// Ours: upstream's methods less its permission tiers, which this RPC layer does not have, and with
// this layer's subscription cleanup in place of upstream's structured-session stream binding.

import { captureAgentCliPolicy } from '../../../../orca-profiles/cloud-auth/active-team-capabilities'
import {
  AgentCliAutoPlanParams,
  AgentCliAutoRunParams,
  AgentCliAutoResultParams,
  AgentCliUpdateCheckParams,
  AgentCliUpdateRunParams
} from '../../../../../shared/rpc-contract/host-management/agent-cli-update-params'
import {
  checkAgentCliUpdates,
  onAgentCliUpdateFinished,
  runAgentCliUpdate
} from '../../../../agent-cli-update/agent-cli-update-service'
import { defineMethod, defineStreamingMethod, type RpcAnyMethod } from '../../core'

let subscriptionSeq = 0

export const AGENT_CLI_UPDATE_METHODS: readonly RpcAnyMethod[] = [
  defineMethod({
    name: 'agentCliUpdate.autoPlan',
    params: AgentCliAutoPlanParams,
    handler: async (_params, { runtime }) => {
      const fence = captureAgentCliPolicy()
      return (await runtime.agentCliAutoUpdate().get()).autoPlan(fence)
    }
  }),
  defineMethod({
    name: 'agentCliUpdate.autoRun',
    params: AgentCliAutoRunParams,
    handler: async (params, { runtime }) => {
      const fence = captureAgentCliPolicy()
      return (await runtime.agentCliAutoUpdate().get()).autoRun(params, fence)
    }
  }),
  defineMethod({
    name: 'agentCliUpdate.autoResult',
    params: AgentCliAutoResultParams,
    handler: async (params, { runtime }) =>
      (await runtime.agentCliAutoUpdate().get()).autoResult(params.requestId)
  }),
  defineMethod({
    name: 'agentCliUpdate.check',
    params: AgentCliUpdateCheckParams,
    handler: ({ agents, refreshModelList }, { runtime }) =>
      checkAgentCliUpdates(
        runtime.getAgentCliUpdateSettings(),
        agents,
        refreshModelList ? { refreshModelList: true } : undefined
      )
  }),
  defineMethod({
    name: 'agentCliUpdate.run',
    params: AgentCliUpdateRunParams,
    handler: ({ agent }, { runtime }) =>
      runAgentCliUpdate(agent, runtime.getAgentCliUpdateSettings())
  }),
  // Names each agent whose update finished, so every client checks again.
  defineStreamingMethod({
    name: 'agentCliUpdate.subscribe',
    params: null,
    handler: async (_params, { runtime, connectionId }, emit) => {
      await new Promise<void>((resolve) => {
        const dispose = onAgentCliUpdateFinished((agent) => emit({ agent }))
        runtime.registerSubscriptionCleanup(
          `agentCliUpdate-${connectionId ?? 'local'}-${++subscriptionSeq}`,
          () => {
            dispose()
            resolve()
          },
          connectionId
        )
        // Tells the client the stream is open.
        emit({ agent: null })
      })
    }
  })
]
