import type { TuiAgentConfig, TuiAgentConfigSource } from './tui-agent-config-types'

/** Claude GLM: our claude-zai wrapper runs the claude CLI against z.ai. */
export const CLAUDE_ZAI_TUI_AGENT_CONFIG_SOURCE: TuiAgentConfigSource = {
  detectCmd: 'claude-zai',
  launchCmd: 'claude-zai',
  expectedProcess: 'claude',
  promptInjectionMode: 'argv',
  draftPromptFlag: '--prefill'
}

/** Upstream's resolver, moved out of its stand-in to keep that file under the line budget. */
export function resolveTuiAgentConfig(source: TuiAgentConfigSource): TuiAgentConfig {
  return {
    ...source,
    launchCmd: source.launchCmd ?? source.detectCmd,
    expectedProcess: source.expectedProcess ?? source.detectCmd
  }
}
