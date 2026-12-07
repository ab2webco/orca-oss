import type {
  OrchestrationCheckOutput,
  OrchestrationMessageSummary
} from '../../shared/orchestration-check-output'
import { fenceQuotedText } from '../../shared/quoted-text-fence'

/** The member-written text in a lead watch `report` line, fenced as quoted data (ORCA-1611). */

const labelOf = (message: OrchestrationMessageSummary, field: string): string =>
  `${message.type ?? 'report'} ${field} ${message.id}`

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** The payload with its envelope summary fenced; a payload with no summary stays as it came. */
function fencedPayloadOf(message: OrchestrationMessageSummary): string | null | undefined {
  const { payload } = message
  if (!payload) {
    return payload
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(payload)
  } catch {
    return payload
  }
  if (!isRecord(parsed) || !isRecord(parsed.envelope)) {
    return payload
  }
  const { summary } = parsed.envelope
  if (typeof summary !== 'string' || summary.trim() === '') {
    return payload
  }
  return JSON.stringify({
    ...parsed,
    envelope: { ...parsed.envelope, summary: fenceQuotedText(labelOf(message, 'summary'), summary) }
  })
}

function fencedMessageOf(message: OrchestrationMessageSummary): OrchestrationMessageSummary {
  const body = message.body ? fenceQuotedText(labelOf(message, 'body'), message.body) : message.body
  return { ...message, body, payload: fencedPayloadOf(message) }
}

/** The result with each message body and envelope summary fenced; the lines Orca writes stay as they are. */
export function fenceLeadReport<T extends OrchestrationCheckOutput>(result: T): T {
  return { ...result, messages: result.messages.map(fencedMessageOf) }
}
