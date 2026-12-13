import type { SupportedUiLocale } from '../../../src/shared/ui-locale'

/** The host screen's own words: its Team/Workspaces switch, the + and ⋯ menus and the Inbox screen. */
export type HostScreenWords = {
  team: string
  workspaces: string
  viewNeedsYou: (view: string, count: number) => string
  add: string
  more: string
  addMember: string
  startFreshLead: string
  newWorkspace: string
  plugins: string
  tasks: string
  accounts: string
  inbox: string
  back: string
  refreshQuestions: string
  connecting: string
  loadingQuestions: string
  inboxUnavailable: string
  couldNotReadQuestions: (message: string) => string
  retry: string
  couldNotRefresh: (message: string) => string
  noQuestions: string
  answerOnDesktop: string
  leadsHeading: (count: number) => string
  thisComputer: string
  thisComputerTitle: string
  readingTeam: string
  olderOrca: (host: string) => string
  showWorkspaces: string
  couldNotReadTeam: (message: string) => string
  noLead: (host: string) => string
  chooseProject: string
}

const WORDS: Record<SupportedUiLocale, HostScreenWords> = {
  en: {
    team: 'Team',
    workspaces: 'Workspaces',
    viewNeedsYou: (view, count) => `${view}, ${count} need you`,
    add: 'Add',
    more: 'More',
    addMember: 'Add member…',
    startFreshLead: 'Start fresh lead…',
    newWorkspace: 'New workspace',
    plugins: 'Plugins',
    tasks: 'Tasks',
    accounts: 'Accounts',
    inbox: 'Inbox',
    back: 'Back',
    refreshQuestions: 'Refresh questions',
    connecting: 'Connecting…',
    loadingQuestions: 'Loading questions…',
    inboxUnavailable: 'The Inbox is unavailable on this host — update Orca on it.',
    couldNotReadQuestions: (message) => `Could not read the questions — ${message}`,
    retry: 'Retry',
    couldNotRefresh: (message) => `Could not refresh — ${message}`,
    noQuestions: 'No questions are waiting for you.',
    answerOnDesktop: 'Answer this one from Orca on the desktop.',
    leadsHeading: (count) => (count === 1 ? 'Lead' : `Leads · ${count}`),
    thisComputer: 'this computer',
    thisComputerTitle: 'This computer',
    readingTeam: 'Reading the team…',
    olderOrca: (host) =>
      `The Orca on ${host} is older than the phone's Team view. Update it to see its leads here.`,
    showWorkspaces: 'Show workspaces',
    couldNotReadTeam: (message) => `Could not read the team — ${message}`,
    noLead: (host) => `No lead is running on ${host}. Open a project, then + › Start fresh lead.`,
    chooseProject: 'Choose a project'
  },
  es: {
    team: 'Equipo',
    workspaces: 'Espacios de trabajo',
    viewNeedsYou: (view, count) => `${view}, ${count} te ${count === 1 ? 'necesita' : 'necesitan'}`,
    add: 'Agregar',
    more: 'Más',
    addMember: 'Agregar miembro…',
    startFreshLead: 'Iniciar un líder nuevo…',
    newWorkspace: 'Nuevo espacio de trabajo',
    plugins: 'Plugins',
    tasks: 'Tareas',
    accounts: 'Cuentas',
    inbox: 'Bandeja',
    back: 'Atrás',
    refreshQuestions: 'Actualizar preguntas',
    connecting: 'Conectando…',
    loadingQuestions: 'Cargando preguntas…',
    inboxUnavailable: 'La Bandeja no está disponible en este host — actualiza Orca en él.',
    couldNotReadQuestions: (message) => `No se pudieron leer las preguntas — ${message}`,
    retry: 'Reintentar',
    couldNotRefresh: (message) => `No se pudo actualizar — ${message}`,
    noQuestions: 'No hay preguntas esperándote.',
    answerOnDesktop: 'Responde esta desde Orca en el escritorio.',
    leadsHeading: (count) => (count === 1 ? 'Líder' : `Líderes · ${count}`),
    thisComputer: 'esta computadora',
    thisComputerTitle: 'Esta computadora',
    readingTeam: 'Leyendo el equipo…',
    olderOrca: (host) =>
      `El Orca de ${host} es anterior a la vista Equipo del teléfono. Actualízalo para ver aquí a sus líderes.`,
    showWorkspaces: 'Ver espacios de trabajo',
    couldNotReadTeam: (message) => `No se pudo leer el equipo — ${message}`,
    noLead: (host) =>
      `No hay ningún líder en ${host}. Abre un proyecto y luego + › Iniciar un líder nuevo.`,
    chooseProject: 'Elegir un proyecto'
  }
}

export const hostScreenWordsOf = (locale: SupportedUiLocale): HostScreenWords => WORDS[locale]
