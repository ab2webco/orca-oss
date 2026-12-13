import type { AgentCliAutoUpdateState } from '../../shared/updater/agent-cli-update-mode'

/** Upstream's automatic Claude CLI update. This build updates no agent CLI on its own, so its
 *  state stays idle, no change is ever announced, and no prompt is claimed. */
export const agentCliAutoUpdateApi = {
  getState: (): Promise<AgentCliAutoUpdateState> =>
    Promise.resolve({ agent: 'claude', status: 'idle' }),
  evaluate: (): Promise<void> => Promise.resolve(),
  claimPrompt: (): Promise<{ claimed: boolean }> => Promise.resolve({ claimed: false }),
  onChanged:
    (_callback: (state: AgentCliAutoUpdateState) => void): (() => void) =>
    () => {}
}

export type AgentCliAutoUpdateApi = typeof agentCliAutoUpdateApi
