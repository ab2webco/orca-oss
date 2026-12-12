import { ipcRenderer } from 'electron'
import type { RuntimeRpcResponse } from '../../shared/runtime-rpc-envelope'
import type { RuntimeApi, RuntimeEnvironmentSubscriptionHandle } from './runtime-api'

export const subscribeLocalRuntime: RuntimeApi['runtime']['subscribe'] = async (
  args,
  callback
): Promise<RuntimeEnvironmentSubscriptionHandle> => {
  const subscriptionId = `desktop-${crypto.randomUUID()}`
  const channel = `runtime:subscription:${subscriptionId}`
  const listener = (_event: Electron.IpcRendererEvent, response: RuntimeRpcResponse<unknown>) =>
    callback(response)
  ipcRenderer.on(channel, listener)
  try {
    await ipcRenderer.invoke('runtime:subscribe', { subscriptionId, ...args })
  } catch (error) {
    ipcRenderer.removeListener(channel, listener)
    throw error
  }
  return {
    unsubscribe: () => {
      ipcRenderer.removeListener(channel, listener)
      ipcRenderer.send('runtime:unsubscribe', { subscriptionId })
    },
    sendBinary: () => {
      throw new Error('Local runtime subscriptions do not accept binary input')
    }
  }
}
