import { RuntimeClientError } from '../runtime-client'

/**
 * The `--to` of `orchestration send`, or undefined when it is left out.
 * Why refuse a blank one: it used to read as absent and sent to the default recipient (ORCA-1707).
 */
export function sendRecipientOf(
  flags: Map<string, string | boolean>,
  type: string | undefined
): string | undefined {
  if (!flags.has('to')) {
    return undefined
  }
  const to = flags.get('to')
  if (typeof to !== 'string' || to.trim() === '') {
    throw new RuntimeClientError(
      'invalid_argument',
      '--to is empty: name the recipient handle, or leave --to out.'
    )
  }
  if ((type === 'worker_done' || type === 'heartbeat') && to.startsWith('@')) {
    throw new RuntimeClientError(
      'invalid_argument',
      `${type} messages belong to one exact Dispatch and cannot target a group address.`
    )
  }
  return to
}
