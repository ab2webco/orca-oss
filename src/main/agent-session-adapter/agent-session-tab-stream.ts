import { z } from 'zod'
import type { RuntimeMobileSessionTabsResult } from '../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type { RpcContext } from '../runtime/rpc/core'
import { agentSessionTabs, type AgentSessionTabInventory } from './agent-session-tab-inventory'

/** Upstream's session.tabs.subscribeAll params: its chat sync asks for the chat tabs alone. */
export const SessionTabsSubscribeAllParams = z
  .object({ scope: z.literal('agent-sessions').optional() })
  .nullish()

type TabsEvent =
  | { type: 'snapshots'; snapshots: RuntimeMobileSessionTabsResult[] }
  | (RuntimeMobileSessionTabsResult & { type: 'updated' })
  | { type: 'end' }

/** The window's own listAll: upstream's chat sync is its only in-process caller, and it reads the
 *  chat tabs this host owns. Phones and paired runtimes keep their terminal inventory. */
export function readsHostChatTabs(context: Pick<RpcContext, 'clientKind' | 'clientId'>): boolean {
  return context.clientKind === undefined && context.clientId === undefined
}

export function listHostChatTabs(inventory: AgentSessionTabInventory = agentSessionTabs): {
  snapshots: RuntimeMobileSessionTabsResult[]
} {
  return { snapshots: inventory.snapshots() }
}

/** The chat tabs this host owns, as upstream's agent-sessions scope streams them. */
export function streamHostChatTabs(
  { runtime, connectionId, requestId, signal }: RpcContext,
  emit: (event: TabsEvent) => void,
  inventory: AgentSessionTabInventory = agentSessionTabs
): void {
  const cleanupPrefix = `session.tabs:${connectionId ?? 'local'}:*`
  const subscriptionId = requestId ? `${cleanupPrefix}:${requestId}` : cleanupPrefix
  let stop = (): void => {}
  let ended = false
  const end = (): void => {
    if (ended) {
      return
    }
    ended = true
    stop()
    emit({ type: 'end' })
  }
  runtime.registerSubscriptionCleanup(subscriptionId, end, connectionId)
  // Why: the window's own streams end by abort, not by an unsubscribe RPC.
  signal?.addEventListener('abort', () => runtime.cleanupSubscription(subscriptionId), {
    once: true
  })
  if (signal?.aborted) {
    runtime.cleanupSubscription(subscriptionId)
    return
  }
  emit({ type: 'snapshots', snapshots: inventory.snapshots() })
  stop = inventory.onChanged((worktreeId) => {
    emit({ type: 'updated', ...inventory.snapshot(worktreeId) })
  })
}
