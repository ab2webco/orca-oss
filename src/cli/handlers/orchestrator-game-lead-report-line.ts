import { bashWord, bashWordOfCli } from '../../shared/bash-cli-word'
import {
  formatMessageReadOnlyTag,
  formatRetiredNotice,
  replyCommandOf,
  type OrchestrationCheckOutput,
  type OrchestrationMessageSummary
} from '../../shared/orchestration-check-output'
import { ticketInText } from '../../shared/orchestrator-game-ticket-id'
import { fenceQuotedText } from '../../shared/quoted-text-fence'

/**
 * A lead watch `report` line: one short notice per message, with the read that prints it whole
 * (ORCA-1616). Member-written text is fenced as quoted data (ORCA-1611).
 */

// Why these caps: a worker_done line stays under ~400 characters, its fence included (ORCA-1616).
export const REPORT_EXCERPT_MAX = 90
const SUBJECT_MAX = 60
const HEAD_SHOWN = 10

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim()

const capped = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text

type Envelope = {
  status: string | null
  summary: string
  artifacts: Record<string, unknown>[]
  claims: unknown[]
}

function envelopeOf(payload: string | null | undefined): Envelope | null {
  let parsed: unknown
  try {
    parsed = payload ? JSON.parse(payload) : null
  } catch {
    return null
  }
  if (!isRecord(parsed) || !isRecord(parsed.envelope)) {
    return null
  }
  const { status, summary, artifacts, verification } = parsed.envelope
  return {
    status: typeof status === 'string' ? status : null,
    summary: typeof summary === 'string' ? summary : '',
    artifacts: Array.isArray(artifacts) ? artifacts.filter(isRecord) : [],
    claims: Array.isArray(verification) ? verification : []
  }
}

const PR_IN_TEXT = /\bPR\s*#(\d+)|\/pull\/(\d+)|\/merge_requests\/(\d+)/i
const HEAD_IN_TEXT = /\bhead(?:\s+sha)?\s*[:=]?\s*([0-9a-f]{7,40})\b/i

const prOf = (text: string): string | null => {
  const match = PR_IN_TEXT.exec(text)
  return match ? (match[1] ?? match[2] ?? match[3]) : null
}

/** The PR and head the message names: a worker_done's own artifacts first, then its text and summary. */
function prAtHeadOf(
  message: OrchestrationMessageSummary,
  envelope: Envelope | null
): string | null {
  const refOf = (kind: string): string | null => {
    const ref = envelope?.artifacts.find((one) => one.kind === kind)?.ref
    return typeof ref === 'string' ? ref : null
  }
  const text = `${message.subject ?? ''}\n${message.body ?? ''}\n${envelope?.summary ?? ''}`
  const prRef = refOf('pr')
  const pr = (prRef ? (prOf(prRef) ?? /^#?(\d+)$/.exec(prRef.trim())?.[1]) : null) ?? prOf(text)
  const commit = refOf('commit')
  const head = commit && /^[0-9a-f]{7,40}$/i.test(commit) ? commit : HEAD_IN_TEXT.exec(text)?.[1]
  if (!pr) {
    return head ? `head ${head.slice(0, HEAD_SHOWN)}` : null
  }
  return `PR #${pr}${head ? `@${head.slice(0, HEAD_SHOWN)}` : ''}`
}

/** A worker_done's verdict without its envelope: status, claims by level, the artifacts left unnamed. */
function outcomeOf(message: OrchestrationMessageSummary, envelope: Envelope | null): string | null {
  if (message.type !== 'worker_done') {
    return null
  }
  if (!envelope) {
    return 'no envelope'
  }
  const levels = new Map<string, number>()
  for (const claim of envelope.claims) {
    const level = isRecord(claim) && typeof claim.level === 'string' ? claim.level : 'unlabeled'
    levels.set(level, (levels.get(level) ?? 0) + 1)
  }
  const claims =
    envelope.claims.length === 0
      ? 'no claims'
      : `claims ${[...levels].map(([level, count]) => `${count} ${level}`).join(' ')}`
  const others = envelope.artifacts.filter((one) => one.kind !== 'pr' && one.kind !== 'commit')
  const more =
    others.length > 0 ? `, ${others.length} more artifact${others.length === 1 ? '' : 's'}` : ''
  return `${envelope.status ?? 'no status'}, ${claims}${more}`
}

function messageLineOf(message: OrchestrationMessageSummary, read: string, tag: string): string {
  const envelope = envelopeOf(message.payload)
  const body = oneLine(message.body ?? '')
  const subject = oneLine(message.subject ?? '')
  const ticket = ticketInText(subject) ?? ticketInText(body)
  const excerpt = body
    ? JSON.stringify(fenceQuotedText('body', capped(body, REPORT_EXCERPT_MAX)))
    : null
  return [
    'report',
    `${message.type ?? 'status'}${tag}`,
    // Why only without a ticket: a member is named after its ticket, and the handle costs ~45 characters.
    ticket ?? `from ${message.from_handle}`,
    prAtHeadOf(message, envelope),
    outcomeOf(message, envelope),
    subject ? JSON.stringify(capped(subject, SUBJECT_MAX)) : null,
    excerpt,
    `read in full: ${read}`
  ]
    .filter((part): part is string => Boolean(part))
    .join(' ')
}

// Why no --terminal: the id alone finds the message on the host that just delivered it, which has --id.
const readInFullOf = (message: OrchestrationMessageSummary, cli: string): string =>
  `${bashWordOfCli(cli)} orchestration inbox --id ${bashWord(message.id)}`

/** One `report` line per message, unanswered question and retired notice in a delivery. */
export function leadReportLinesOf(result: OrchestrationCheckOutput, cli: string): string[] {
  const compatibilityActive = Boolean(
    result.legacyCompatibility && !result.legacyCompatibility.readOnly
  )
  const replay = result.legacyCompatibility?.recovery ? ' [replay, may have been seen]' : ''
  const questions = (result.unansweredQuestions ?? []).map(
    (question) =>
      `report unanswered question ${question.id}: ${question.askerHandle} still waits in ask for your reply. Answer it: ${replyCommandOf(question.id, cli)}`
  )
  const retired = formatRetiredNotice(result.retired).trim()
  const messages = result.messages.map((message) =>
    messageLineOf(
      message,
      readInFullOf(message, cli),
      `${formatMessageReadOnlyTag(message, compatibilityActive)}${replay}`
    )
  )
  return [...questions, ...(retired ? [`report ${retired}`] : []), ...messages]
}
