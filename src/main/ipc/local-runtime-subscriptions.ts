import { ipcMain, type WebContents } from 'electron'
import type { RuntimeRpcResponse } from '../../shared/runtime-rpc-envelope'
import type { RpcDispatcher } from '../runtime/rpc/dispatcher'

type StreamingDispatcher = Pick<RpcDispatcher, 'dispatchStreaming'>

const subscriptionsBySender = new WeakMap<WebContents, Map<string, AbortController>>()

function subscriptionsFor(sender: WebContents): Map<string, AbortController> {
  let subscriptions = subscriptionsBySender.get(sender)
  if (!subscriptions) {
    const created = new Map<string, AbortController>()
    subscriptionsBySender.set(sender, created)
    // Why: a reloaded or closed window cannot unsubscribe; its streams end with it.
    sender.once('destroyed', () => {
      for (const controller of created.values()) {
        controller.abort()
      }
      created.clear()
    })
    subscriptions = created
  }
  return subscriptions
}

/** The window's own streaming RPCs (agentSession.subscribe and the like), as a paired client
 *  reaches them over its socket; each response arrives on `runtime:subscription:<id>`. */
export function registerLocalRuntimeSubscriptions(dispatcher: StreamingDispatcher): void {
  ipcMain.removeHandler('runtime:subscribe')
  ipcMain.removeAllListeners('runtime:unsubscribe')
  ipcMain.handle(
    'runtime:subscribe',
    (event, args: { subscriptionId: string; method: string; params?: unknown }) => {
      if (event.senderFrame !== event.sender.mainFrame) {
        throw new Error('Runtime subscription must originate from the current main frame')
      }
      if (typeof args?.subscriptionId !== 'string' || typeof args.method !== 'string') {
        throw new Error('Runtime subscription needs a subscription id and a method')
      }
      const subscriptions = subscriptionsFor(event.sender)
      subscriptions.get(args.subscriptionId)?.abort()
      const controller = new AbortController()
      subscriptions.set(args.subscriptionId, controller)
      const channel = `runtime:subscription:${args.subscriptionId}`
      // Streaming outlives this call; unsubscribe or the window's end cancels it.
      void dispatcher.dispatchStreaming(
        {
          id: args.subscriptionId,
          authToken: 'desktop-ipc',
          method: args.method,
          params: args.params
        },
        (response) => {
          if (!controller.signal.aborted && !event.sender.isDestroyed()) {
            event.sender.send(channel, JSON.parse(response) as RuntimeRpcResponse<unknown>)
          }
        },
        { signal: controller.signal, clientId: 'desktop-renderer', clientKind: 'runtime' }
      )
      return { subscribed: true }
    }
  )
  ipcMain.on('runtime:unsubscribe', (event, args: { subscriptionId?: unknown }) => {
    const subscriptions = subscriptionsBySender.get(event.sender)
    if (typeof args?.subscriptionId !== 'string' || !subscriptions) {
      return
    }
    subscriptions.get(args.subscriptionId)?.abort()
    subscriptions.delete(args.subscriptionId)
  })
}
