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
// Why: a polite ask often has no "?" ("Thanks, please confirm which port"); it still waits on the person.
const REQUEST_WORDS =
  /(?:^|[^a-z\u00c0-\u024f])(?:please|pls|could you|can you|would you|will you|should i|should we|shall i|do you|let me know|tell me|confirm|which|whether|prefer|want me|por favor|podr[ií]as|puedes|quieres|prefieres|confirma|conf[ií]rmame|av[ií]same|dime|cu[aá]l|deber[ií]a|debo)(?![a-z\u00c0-\u024f])/i
// Why: "let me know if you need anything" offers help and asks nothing; copied on, two agents trade them.
const OFFER =
  /(?:let me know|tell me|ping me|av[ií]same|dime)\s+(?:if|si)\s+(?:you need|anything|there(?:'s| is) anything|necesitas|algo)[^.!;]*/gi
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
  const asked = plain.replace(OFFER, ' ')
  return (
    plain.length > 0 &&
    plain.length <= ACK_MAX &&
    !plain.includes('?') &&
    ACK_LEAD_IN.test(plain) &&
    !NEEDS_WORDS.test(asked) &&
    !REQUEST_WORDS.test(asked)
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
