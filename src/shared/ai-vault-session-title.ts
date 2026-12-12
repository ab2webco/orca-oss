import type { ExecutionHostId } from './execution-host'
// Why: upstream v1.4.304's type covers ours, so our code and the copied chat code share it (ORCA-1718).
import type { AiVaultSessionTitle } from './ai-vault/contracts/ai-vault-session-title'

export const AI_VAULT_SESSION_TITLE_REQUEST_MAX_COUNT = 64

export type { AiVaultSessionTitle }

export type AiVaultSessionTitleRequest = {
  agent: AiVaultSessionTitle['agent']
  sessionId: string
  transcriptPath?: string
}

export type AiVaultSessionTitlesArgs = {
  executionHostScope?: ExecutionHostId
  requests: AiVaultSessionTitleRequest[]
}

export type AiVaultSessionTitlesResult = {
  titles: AiVaultSessionTitle[]
}

export function isAiVaultTitleAgent(
  agent: string | null | undefined
): agent is AiVaultSessionTitle['agent'] {
  return agent === 'claude' || agent === 'codex'
}
