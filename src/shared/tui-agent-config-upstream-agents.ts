import type { TuiAgentConfig } from './tui-agent-config-types'
import type { UpstreamOnlyTuiAgent } from './tui-agent-upstream-boundary'

// Why fewer fields than upstream: readiness signals, trust presets and retry budgets our terminal
// layer does not implement (zcode, dsh, opencode2, qoder) are left out rather than half-honoured.
export const UPSTREAM_ONLY_TUI_AGENT_CONFIG: Record<UpstreamOnlyTuiAgent, TuiAgentConfig> = {
  codebuddy: {
    detectCmd: 'codebuddy',
    detectCmdAliases: ['cbc'],
    launchCmd: 'codebuddy',
    expectedProcess: 'codebuddy',
    promptInjectionMode: 'argv'
  },
  opencode2: {
    detectCmd: 'opencode2',
    launchCmd: 'opencode2 --standalone',
    expectedProcess: 'opencode2',
    promptInjectionMode: 'flag-prompt',
    draftPasteReadySignal: 'render-cursor-after-bracketed-paste',
    draftPasteReadyTimeoutMs: 20_000
  },
  'minimax-code': {
    detectCmd: 'mcode',
    launchCmd: 'mcode',
    expectedProcess: 'minimax-code',
    promptInjectionMode: 'argv',
    argvPromptSeparator: '--'
  },
  qoder: {
    detectCmd: 'qodercli',
    detectCmdAliases: ['qoder'],
    launchCmd: 'qodercli',
    expectedProcess: 'qodercli',
    promptInjectionMode: 'flag-prompt-interactive'
  },
  'qoder-cn': {
    detectCmd: 'qoderclicn',
    detectCmdAliases: ['qodercn'],
    launchCmd: 'qoderclicn',
    expectedProcess: 'qoderclicn',
    promptInjectionMode: 'flag-prompt-interactive'
  },
  freebuff: {
    detectCmd: 'freebuff',
    launchCmd: 'freebuff',
    expectedProcess: 'freebuff',
    promptInjectionMode: 'stdin-after-start'
  },
  muse: {
    detectCmd: 'muse',
    launchCmd: 'muse --trust-workspace',
    expectedProcess: 'muse',
    promptInjectionMode: 'stdin-after-start',
    windowsInputRecordPasteNewline: 'alt-enter'
  },
  zcode: {
    detectCmd: 'zcode',
    launchCmd: 'zcode',
    expectedProcess: 'zcode-cli',
    promptInjectionMode: 'stdin-after-start'
  },
  dsh: {
    detectCmd: 'dsh-tui',
    detectCmdAliases: ['dst'],
    detectRequiredCommands: ['dsh'],
    launchCmd: 'dsh-tui .',
    expectedProcess: 'dsh',
    promptInjectionMode: 'stdin-after-start'
  },
  reasonix: {
    detectCmd: 'reasonix',
    launchCmd: 'reasonix',
    expectedProcess: 'reasonix',
    promptInjectionMode: 'stdin-after-start'
  },
  jcode: {
    detectCmd: 'jcode',
    launchCmd: 'jcode',
    expectedProcess: 'jcode',
    promptInjectionMode: 'stdin-after-start'
  }
}
