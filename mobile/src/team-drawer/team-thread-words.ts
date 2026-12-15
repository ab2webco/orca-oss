import type { SupportedUiLocale } from '../../../src/shared/ui-locale'
import type { GameTeamPostKind } from '../../../src/shared/orchestrator-game-team-thread'

/** The Team thread's words on the phone, the same as the desktop's Thread says them (ORCA-1702). */
export type TeamThreadWords = {
  lead: string
  you: string
  started: (who: string, ticket: string) => string
  /** The tag of a post kind that has one, as the desktop's kind tag reads. */
  kind: Partial<Record<GameTeamPostKind, string>>
  rejected: string
  failed: string
  /** The person's words a reply answers, shown once (ORCA-1754). */
  quote: (words: string) => string
  /** Who an `@name` post reached besides the lead. */
  to: (names: string) => string
  showMore: string
  showLess: string
  recommended: string
  answerOption: (option: string) => string
  /** The text box beside a question's options. */
  other: string
  toTeam: string
  toMember: (name: string) => string
  members: string
  empty: string
  reading: string
  unavailable: string
  olderHost: string
  earlier: (count: number) => string
  savedToMemory: string
  seen: (count: number) => string
  files: (count: number) => string
  yourAnswer: (ticket: string) => string
  sendAnswer: string
  send: string
  post: string
  postLabel: string
  sendPost: string
  answerOnDesktop: string
}

const WORDS: Record<SupportedUiLocale, TeamThreadWords> = {
  en: {
    lead: 'Lead',
    you: 'You',
    started: (who, ticket) => `${who} started ${ticket}`,
    kind: { report: 'Report', ready: 'Merge ready', question: 'Question', blocked: 'Escalation' },
    rejected: 'Rejected',
    failed: 'Failed',
    quote: (words) => `You wrote: “${words}”`,
    to: (names) => `to ${names}`,
    showMore: 'Show more',
    showLess: 'Show less',
    recommended: 'Recommended',
    answerOption: (option) => `Answer ${option}`,
    other: 'Other answer',
    toTeam: 'To the team: the lead reads it and passes it on',
    toMember: (name) => `To @${name}; the lead sees it too`,
    members: 'Members',
    empty: 'Nobody on the team has written yet.',
    reading: 'Reading the Team thread…',
    unavailable: 'Update Orca on this computer to read the Team thread here.',
    olderHost:
      "This host's Orca shows only the members' mail here; update it to see the whole team.",
    earlier: (count) => `Show ${count} earlier`,
    savedToMemory: 'Saved to memory',
    seen: (count) => `seen ${count} times`,
    files: (count) => (count === 1 ? '1 file' : `${count} files`),
    yourAnswer: (ticket) => `Your answer to ${ticket}`,
    sendAnswer: 'Send answer',
    send: 'Send',
    post: 'Message the team, or @name a member',
    postLabel: 'Your message to the team',
    sendPost: 'Send to the team',
    answerOnDesktop: 'Update Orca on this computer to answer here.'
  },
  es: {
    lead: 'Lead',
    you: 'Tú',
    started: (who, ticket) => `${who} empezó ${ticket}`,
    kind: {
      report: 'Informe',
      ready: 'Listo para merge',
      question: 'Pregunta',
      blocked: 'Escalamiento'
    },
    rejected: 'Rechazado',
    failed: 'Falló',
    quote: (words) => `Escribiste: «${words}»`,
    to: (names) => `para ${names}`,
    showMore: 'Ver más',
    showLess: 'Ver menos',
    recommended: 'Recomendada',
    answerOption: (option) => `Responder ${option}`,
    other: 'Otra respuesta',
    toTeam: 'Para el equipo: el lead lo lee y lo reenvía',
    toMember: (name) => `Para @${name}; el lead también lo ve`,
    members: 'Miembros',
    empty: 'Nadie del equipo ha escrito todavía.',
    reading: 'Leyendo el hilo del equipo…',
    unavailable: 'Actualiza Orca en esta computadora para leer aquí el hilo del equipo.',
    olderHost:
      'El Orca de este host solo muestra aquí el correo de los miembros; actualízalo para ver a todo el equipo.',
    earlier: (count) => `Ver ${count} anteriores`,
    savedToMemory: 'Guardado en memoria',
    seen: (count) => `visto ${count} veces`,
    files: (count) => (count === 1 ? '1 archivo' : `${count} archivos`),
    yourAnswer: (ticket) => `Tu respuesta a ${ticket}`,
    sendAnswer: 'Enviar respuesta',
    send: 'Enviar',
    post: 'Escribe al equipo, o @nombre a un miembro',
    postLabel: 'Tu mensaje al equipo',
    sendPost: 'Enviar al equipo',
    answerOnDesktop: 'Actualiza Orca en esta computadora para responder aquí.'
  }
}

export function teamThreadWordsOf(locale: SupportedUiLocale): TeamThreadWords {
  return WORDS[locale]
}
