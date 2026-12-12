// ORCA-1718 stand-in: upstream's toasts, without its resume-refusal wording, which our hosts never send.
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { agentLabel } from '../../../../../../shared/ai-vault/session-display/ai-vault-session-filters'
import type { AiVaultAgent } from '../../../../../../shared/ai-vault/contracts/ai-vault-types'

export function notifyAiVaultSessionQueued(agent: AiVaultAgent): void {
  toast.success(
    translate(
      'auto.components.right.sidebar.AiVaultPanel.agentSessionQueued',
      '{{value0}} session queued',
      { value0: agentLabel(agent) }
    )
  )
}

export function notifyAiVaultSessionPreparationFailure(
  error: unknown,
  _agent: AiVaultAgent,
  describeFailure: (message: string) => string = (message) => message
): void {
  toast.error(error instanceof Error ? describeFailure(error.message) : String(error))
}
