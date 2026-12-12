// ORCA-1718 stand-in: our build has no webhooks, so there is no signing secret to set.
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { WebhookSummary } from '../../../../../shared/rpc-contract/webhooks-params'

export function WebhookSecretDialog(_props: {
  target: RuntimeClientTarget
  summary: WebhookSummary
  botName: string
  open: boolean
  onOpenChange: (open: boolean) => void
}): React.JSX.Element | null {
  return null
}
