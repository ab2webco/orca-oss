import { ipcRenderer } from 'electron'
import type { AgentCliAutoUpdateState } from '../../shared/updater/agent-cli-update-mode'

/** Upstream's automatic Claude CLI update, run by main (ipc/settings/agent-cli-auto-update.ts). */
export const agentCliAutoUpdateApi = {
  getState: (): Promise<AgentCliAutoUpdateState> =>
    ipcRenderer.invoke('agentCliAutoUpdate:getState'),
  evaluate: (): Promise<void> => ipcRenderer.invoke('agentCliAutoUpdate:evaluate'),
  claimPrompt: (): Promise<{ claimed: boolean }> =>
    ipcRenderer.invoke('agentCliAutoUpdate:claimPrompt'),
  onChanged: (callback: (state: AgentCliAutoUpdateState) => void): (() => void) => {
    const listener = (_event: Electron.IpcRendererEvent, state: AgentCliAutoUpdateState) =>
      callback(state)
    ipcRenderer.on('agentCliAutoUpdate:changed', listener)
    return () => ipcRenderer.removeListener('agentCliAutoUpdate:changed', listener)
  }
}

export type AgentCliAutoUpdateApi = typeof agentCliAutoUpdateApi
