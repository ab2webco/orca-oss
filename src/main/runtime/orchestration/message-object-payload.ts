import type { MessageRow } from './types'

/** Workers write message payloads, so anything but a JSON object reads as {} and calls onInvalid. */
export function parseObjectPayload(
  msg: Pick<MessageRow, 'payload'>,
  onInvalid: () => void = () => {}
): Record<string, unknown> {
  if (!msg.payload) {
    return {}
  }

  try {
    const parsed: unknown = JSON.parse(msg.payload)
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>
    }
    onInvalid()
    return {}
  } catch {
    onInvalid()
    return {}
  }
}
