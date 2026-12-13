import { z } from 'zod'
import { defineMethod, defineStreamingMethod, type RpcAnyMethod } from '../core'
import { projectSessionTabAgentStatus } from './session-tab-agent-status-projection'
import {
  listHostChatTabs,
  readsHostChatTabs,
  SessionTabsSubscribeAllParams,
  streamHostChatTabs
} from '../../../agent-session-adapter/agent-session-tab-stream'

/** The every-worktree reads: the full tab inventory, or the host's own chat tabs for upstream's chat sync. */
export const SESSION_TAB_ALL_METHODS: RpcAnyMethod[] = [
  defineMethod({
    name: 'session.tabs.listAll',
    params: null,
    handler: async (_params, context) => {
      if (readsHostChatTabs(context)) {
        return listHostChatTabs()
      }
      const { runtime, pairedDeviceId, clientKind, clientCapabilities } = context
      return {
        snapshots: (await runtime.listAllMobileSessionTabs(pairedDeviceId)).map((snapshot) =>
          projectSessionTabAgentStatus(snapshot, clientKind, clientCapabilities)
        )
      }
    }
  }),
  defineStreamingMethod({
    name: 'session.tabs.subscribeAll',
    params: SessionTabsSubscribeAllParams,
    handler: async (params, context, emit) => {
      if (params?.scope === 'agent-sessions') {
        streamHostChatTabs(context, emit)
        return
      }
      const { runtime, connectionId, requestId, pairedDeviceId, clientKind, clientCapabilities } =
        context
      let unsubscribe = (): void => {}
      let closed = false
      // Why: initial listAll errors should return one RPC error, not a leaked
      // subscription cleanup that later emits a stray end frame.
      let initialized = false
      const cleanupPrefix = `session.tabs:${connectionId ?? 'local'}:*`
      const subscriptionId = requestId ? `${cleanupPrefix}:${requestId}` : cleanupPrefix
      // Why: shared-control can carry multiple all-tab subscribers on one
      // socket; include the RPC id so closing one does not evict siblings.
      runtime.registerSubscriptionCleanup(
        subscriptionId,
        () => {
          closed = true
          unsubscribe()
          if (initialized) {
            emit({ type: 'end' })
          }
        },
        connectionId
      )

      if (closed) {
        return
      }
      const snapshots = await Promise.resolve(
        runtime.listAllMobileSessionTabs(pairedDeviceId)
      ).catch((error) => {
        runtime.cleanupSubscription(subscriptionId)
        throw error
      })
      if (closed) {
        return
      }
      emit({
        type: 'snapshots',
        snapshots: snapshots.map((snapshot) =>
          projectSessionTabAgentStatus(snapshot, clientKind, clientCapabilities)
        )
      })
      initialized = true

      if (closed) {
        return
      }
      unsubscribe = runtime.onMobileSessionTabsChanged((snapshot) => {
        emit({
          type: 'updated',
          ...projectSessionTabAgentStatus(snapshot, clientKind, clientCapabilities)
        })
      }, pairedDeviceId)
    }
  }),
  defineMethod({
    name: 'session.tabs.unsubscribeAll',
    params: z
      .object({
        subscriptionId: z.string().min(1).optional()
      })
      .nullish(),
    handler: async (params, { runtime, connectionId }) => {
      const cleanupPrefix = `session.tabs:${connectionId ?? 'local'}:*`
      if (params?.subscriptionId) {
        runtime.cleanupSubscription(`${cleanupPrefix}:${params.subscriptionId}`)
        return { unsubscribed: true }
      }
      runtime.cleanupSubscription(cleanupPrefix)
      runtime.cleanupSubscriptionsByPrefix(`${cleanupPrefix}:`)
      return { unsubscribed: true }
    }
  })
]
