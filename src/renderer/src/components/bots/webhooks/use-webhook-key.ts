// ORCA-1718 stand-in: our build has no webhooks, so Reveal and Copy say webhooks are unavailable instead of reading a key.
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { WebhookKey, WebhookSummary } from '../../../../../shared/rpc-contract/webhooks-params'
import { webhookErrorMessage } from './webhook-copy'

export type WebhookKeyCopy = 'url' | 'key'

export type WebhookKeyControls = {
  revealed: WebhookKey | null
  busy: boolean
  reveal: () => void
  hide: () => void
  /** Resolves whether it copied; `quiet` leaves the confirmation to the caller. */
  copy: (what: WebhookKeyCopy, options?: { quiet?: boolean }) => Promise<boolean>
}

/** Everything a shown key belongs to; the key fields remount, dropping it, when this changes. */
export function useWebhookKeyScope(target: RuntimeClientTarget, summary: WebhookSummary): string {
  const account = useAppStore((s) =>
    s.orcaProfileAuthStatus
      ? `${s.orcaProfileAuthStatus.activeProfileId}:${s.orcaProfileAuthStatus.state}`
      : 'signed-out'
  )
  const host = target.kind === 'local' ? 'local' : `env:${target.environmentId}`
  return [host, summary.hookId, summary.state, summary.keyGeneration, account].join('|')
}

/** The hook a copy reads its key from: its execution host, and the bot named in errors. */
export type WebhookKeySource = { target: RuntimeClientTarget; hookId: string; botName: string }

export function useWebhookKey({ target, botName }: WebhookKeySource): WebhookKeyControls {
  const unavailable = (): void => {
    toast.error(webhookErrorMessage('webhooks_unavailable', botName, target))
  }
  return {
    revealed: null,
    busy: false,
    reveal: unavailable,
    hide: () => {},
    copy: async () => {
      unavailable()
      return false
    }
  }
}

export async function copyWebhookUrl(
  { target, botName }: WebhookKeySource,
  _options?: { quiet?: boolean }
): Promise<boolean> {
  toast.error(webhookErrorMessage('webhooks_unavailable', botName, target))
  return false
}
