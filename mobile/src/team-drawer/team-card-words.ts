import type { SupportedUiLocale } from '../../../src/shared/ui-locale'
import type { GameReviewGate } from '../../../src/shared/orchestrator-game-review-gate'
import { teamWorkWordsOf } from './team-work-words'
import type { TeamCondition, TeamFlowPhase } from '../../../src/shared/team-panel-model-types'
import type { TeamMemberRow } from './team-drawer-model'

type Words = {
  state: Record<TeamMemberRow['state'], string>
  phase: Record<TeamFlowPhase, string>
  waitingForAnswer: string
  permissionPrompt: (tool: string | null) => string
  /** The few words a compact row says for it. */
  permissionShort: string
  answerInTerminal: string
  waitingOn: (count: number) => string
  loggedOut: string
  limitReached: string
  limitResetsIn: (age: string) => string
  ciGreen: string
  ciFailing: string
  ciRunning: string
  merged: string
  comments: (count: number) => string
  /** The desktop card's gate words; running and findings are the PRs tab's own (ORCA-1519). */
  reviewGate: Record<GameReviewGate, string>
  answerInInbox: string
  answer: string
  openTerminal: string
  terminal: string
  terminalOnHost: (host: string) => string
  pair: string
  condition: Record<TeamCondition, string>
  lead: string
  orchestrating: (action: string) => string
  leadAsksOn: (ticket: string) => string
  leadAsks: string
  coordinates: (count: number) => string
  advisorName: string
  followLead: string
  showAll: string
  advisor: string
  advisorSource: string
  level: (level: number) => string
  xpProgress: (into: number, need: number) => string
  now: string
  needYou: (count: number) => string
  workingOf: (working: number, total: number) => string
  noMembers: string
  team: string
  inbox: string
  openTeam: (peek: string) => string
  closeTeam: (peek: string) => string
  members: (count: number) => string
  noMembersRunning: string
  metrics: string
  mergedOn: (day: string) => string
  mergedIn: (days: number) => string
  medianLeadTime: string
}

// Why these words: they match desktop's teamPanel catalog, so both surfaces say the same.
// Why `mergedIn` keeps a no-break space: a narrow tile wrapped the "d" alone onto its own line.
const WORDS: Record<SupportedUiLocale, Words> = {
  en: {
    state: { waiting: 'Waiting for you', working: 'Working', idle: 'Idle', done: 'Done' },
    phase: {
      plan: 'Planning',
      docs: 'Documenting',
      code: 'Coding',
      tests: 'Testing',
      pr: 'In PR',
      merge: 'Merging'
    },
    waitingForAnswer: 'Waiting for your answer',
    permissionPrompt: (tool) =>
      tool ? `Permission prompt: ${tool}` : 'Permission prompt in its terminal',
    permissionShort: 'Permission prompt',
    answerInTerminal: 'Answer in its terminal',
    waitingOn: (count) => `Waiting on ${count} agent${count === 1 ? '' : 's'}`,
    loggedOut: 'Logged out',
    limitReached: 'Usage limit reached',
    limitResetsIn: (age) => `Usage limit · resets in ${age}`,
    ciGreen: 'CI green',
    ciFailing: 'CI failing',
    ciRunning: 'CI running',
    merged: 'Merged',
    comments: (count) => `${count} comment${count === 1 ? '' : 's'}`,
    reviewGate: {
      none: 'No review',
      running: teamWorkWordsOf('en').reason.reviewing,
      findings: teamWorkWordsOf('en').reason.findingsOpen,
      clean: 'Review clean'
    },
    answerInInbox: 'Answer in Inbox',
    answer: 'Answer',
    openTerminal: 'Open terminal',
    terminal: 'Terminal',
    terminalOnHost: (host) => `Its terminal is on ${host}`,
    pair: 'Pair',
    condition: {
      working: 'Working',
      waiting: 'Waiting for you',
      idle: 'Idle',
      done: 'Done',
      starting: 'Starting',
      queued: 'Queued',
      paused: 'Paused',
      asleep: 'Asleep',
      limited: 'Usage limit reached',
      loggedOut: 'Logged out',
      unreachable: 'Host unreachable',
      gone: 'Session closed',
      startFailed: 'Failed to start'
    },
    lead: 'Lead',
    orchestrating: (action) => `Orchestrating · ${action}`,
    leadAsksOn: (ticket) => `Waiting for you · Question on ${ticket}`,
    leadAsks: 'Waiting for you',
    coordinates: (count) => `Coordinates ${count} agent${count === 1 ? '' : 's'}`,
    advisorName: 'Wizard',
    followLead: 'Follow the lead',
    showAll: 'Show all',
    advisor: 'Advisor',
    advisorSource: 'Jev',
    level: (level) => `Lv ${level}`,
    xpProgress: (into, need) => `${into}/${need} XP`,
    now: 'now',
    needYou: (count) => `${count} ${count === 1 ? 'needs' : 'need'} you`,
    workingOf: (working, total) => `${working} working · ${total} member${total === 1 ? '' : 's'}`,
    noMembers: 'No members running',
    team: 'Team',
    inbox: 'Inbox',
    openTeam: (peek) => `Open Team, ${peek}`,
    closeTeam: (peek) => `Close Team, ${peek}`,
    members: (count) => `Members (${count})`,
    noMembersRunning: 'No members running.',
    metrics: 'Metrics',
    mergedOn: (day) => `Merged on ${day}`,
    mergedIn: (days) => `Merged in ${days} d`,
    medianLeadTime: 'Median lead time'
  },
  es: {
    state: { waiting: 'Esperándote', working: 'Trabajando', idle: 'En reposo', done: 'Terminado' },
    phase: {
      plan: 'Planeando',
      docs: 'Documentando',
      code: 'Programando',
      tests: 'Probando',
      pr: 'En PR',
      merge: 'En merge'
    },
    waitingForAnswer: 'Esperando tu respuesta',
    permissionPrompt: (tool) =>
      tool ? `Permiso pendiente: ${tool}` : 'Permiso pendiente en su terminal',
    permissionShort: 'Pide permiso',
    answerInTerminal: 'Responder en su terminal',
    waitingOn: (count) => `Esperando a ${count} agente${count === 1 ? '' : 's'}`,
    loggedOut: 'Sesión cerrada en la cuenta',
    limitReached: 'Límite de uso alcanzado',
    limitResetsIn: (age) => `Límite de uso · se renueva en ${age}`,
    ciGreen: 'CI en verde',
    ciFailing: 'CI fallando',
    ciRunning: 'CI en curso',
    merged: 'Mergeado',
    comments: (count) => `${count} comentario${count === 1 ? '' : 's'}`,
    reviewGate: {
      none: 'Sin revisión',
      running: teamWorkWordsOf('es').reason.reviewing,
      findings: teamWorkWordsOf('es').reason.findingsOpen,
      clean: 'Revisión limpia'
    },
    answerInInbox: 'Responder en Bandeja',
    answer: 'Responder',
    openTerminal: 'Abrir terminal',
    terminal: 'Terminal',
    terminalOnHost: (host) => `Su terminal está en ${host}`,
    pair: 'Emparejar',
    condition: {
      working: 'Trabajando',
      waiting: 'Esperándote',
      idle: 'En reposo',
      done: 'Terminado',
      starting: 'Arrancando',
      queued: 'En cola',
      paused: 'En pausa',
      asleep: 'Dormido',
      limited: 'Límite de uso alcanzado',
      loggedOut: 'Sesión cerrada en la cuenta',
      unreachable: 'Host sin conexión',
      gone: 'Sesión cerrada',
      startFailed: 'No pudo arrancar'
    },
    lead: 'Líder',
    orchestrating: (action) => `Orquestando · ${action}`,
    leadAsksOn: (ticket) => `Te espera · Pregunta sobre ${ticket}`,
    leadAsks: 'Te espera',
    coordinates: (count) => `Coordina ${count} agente${count === 1 ? '' : 's'}`,
    advisorName: 'Mago',
    followLead: 'Seguir al lead',
    showAll: 'Ver todo',
    advisor: 'Advisor',
    advisorSource: 'Jev',
    level: (level) => `Nv ${level}`,
    xpProgress: (into, need) => `${into}/${need} XP`,
    now: 'ahora',
    needYou: (count) => `${count} te ${count === 1 ? 'necesita' : 'necesitan'}`,
    workingOf: (working, total) =>
      `${working} trabajando · ${total} miembro${total === 1 ? '' : 's'}`,
    noMembers: 'Ningún miembro en marcha',
    team: 'Equipo',
    inbox: 'Bandeja',
    openTeam: (peek) => `Abrir Equipo, ${peek}`,
    closeTeam: (peek) => `Cerrar Equipo, ${peek}`,
    members: (count) => `Miembros (${count})`,
    noMembersRunning: 'Ningún miembro en marcha.',
    metrics: 'Métricas',
    mergedOn: (day) => `Mergeados el ${day}`,
    mergedIn: (days) => `Mergeados en ${days} d`,
    medianLeadTime: 'Tiempo de entrega mediano'
  }
}

export const teamCardWordsOf = (locale: SupportedUiLocale): Words => WORDS[locale]
export type TeamCardWords = Words
