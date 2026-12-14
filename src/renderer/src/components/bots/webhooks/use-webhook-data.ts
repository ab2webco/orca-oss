// ORCA-1718 stand-in: our build has no webhooks, so every hook read fails as unavailable and the cards say so.
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { WebhookSummary } from '../../../../../shared/rpc-contract/webhooks-params'
import type { WebhookErrorCode } from './webhook-host-client'

/** How often "last call 4 min ago" labels move on. */
export const WEBHOOK_AGO_TICK_MS = 30_000

export type WebhookRead<T> =
  | { status: 'loading' }
  /** refreshError: the latest read failed, so this is the last good answer. */
  | { status: 'ready'; value: T; refreshError: WebhookErrorCode | null }
  | { status: 'failed'; error: WebhookErrorCode }

const UNAVAILABLE: WebhookRead<never> = { status: 'failed', error: 'webhooks_unavailable' }

/** After an owner action every shown card reads again; nothing reads on our build. */
export function notifyWebhooksChanged(): void {}

/** One hook, for its chat card. */
export function useWebhookSummary(
  _target: RuntimeClientTarget,
  _hookId: string
): WebhookRead<WebhookSummary> {
  return UNAVAILABLE
}

/** One hook, for a card that waits for the URL. */
export function usePendingWebhookSummary(
  _target: RuntimeClientTarget,
  _hookId: string
): WebhookRead<WebhookSummary> {
  return UNAVAILABLE
}
