/** What makes a member's mail to the lead something the person must answer (ORCA-1754). */

export type GameTeamAskMail = {
  /** The orchestration type: question, decision_gate, escalation… */
  kind: string
  subject: string
  body: string
  options?: readonly string[]
}

// Why a lead-in and a stop: "No, thanks" acknowledges, "No CI runner is free" reports a block.
const ACK_LEAD_IN =
  /^(?:no|nope|yes|yep|ok|okay|sure|fine|thanks|thank you|thx|got it|noted|understood|will do|sounds good|ack|acknowledged|roger|perfect|great|done|gracias|entendido|anotado|de acuerdo|listo|vale|perfecto|sí|si|claro)(?:\s*[,.!:;—–-]|\s*$)/i
// Why: an acknowledgement that names one of these still asks for something.
const NEEDS_WORDS =
  /\b(?:block(?:ed|s|ing)?|need(?:s|ed)?|cannot|can't|unable|fail(?:s|ed|ing)?|error|help|decide|decision|approve|permission|stuck|necesito|bloquead[oa]|falla|ayuda|decid[ei]r?)\b/i
const ACK_MAX = 240

const plainOf = (text: string): string =>
  text
    .replace(/`{3}[\s\S]*?`{3}/g, ' ')
    // Why: "Thanks @Bramble!" acknowledges as much as "Thanks!".
    .replace(/(^|\s)@[\w.-]+/g, '$1')
    .replace(/[*_`>#~]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/** Words that only acknowledge, like "no, thanks, I only wait for CI": nothing to answer. */
export function isGameTeamAcknowledgement(text: string): boolean {
  const plain = plainOf(text)
  return (
    plain.length > 0 &&
    plain.length <= ACK_MAX &&
    !plain.includes('?') &&
    ACK_LEAD_IN.test(plain) &&
    !NEEDS_WORDS.test(plain)
  )
}

/**
 * Whether the mail waits on an answer: a decision gate, a blocking question or offered options
 * always do; an escalation does unless it is a resent report or only acknowledges. When unsure it
 * stays pending, since a hidden real question costs more than one extra row.
 */
export function gameTeamMailAsks(mail: GameTeamAskMail): boolean {
  if (mail.kind === 'decision_gate' || mail.kind === 'question') {
    return true
  }
  if ((mail.options?.length ?? 0) > 0) {
    return true
  }
  // Why: the brief tells a member whose worker_done Orca refused to resend it as an escalation `report`.
  if (mail.kind === 'escalation' && mail.subject.trim().toLowerCase() === 'report') {
    return false
  }
  return !isGameTeamAcknowledgement(mail.body)
}

export type GameTeamAskOption = { label: string; recommended: boolean }

// Why a label mark: `ask --options` carries only labels, so the asker marks its pick in the label.
const RECOMMENDED_MARK = /\s*[([]\s*(?:recommended|recomendad[oa])\s*[)\]]\s*$/i

/** The asker's options as buttons, its marked pick flagged and the mark dropped from the label. */
export function gameTeamAskOptionsOf(options: readonly string[] | undefined): GameTeamAskOption[] {
  return (options ?? []).flatMap((option) => {
    const label = option.replace(RECOMMENDED_MARK, '').trim()
    return label ? [{ label, recommended: label !== option.trim() }] : []
  })
}
