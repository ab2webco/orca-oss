import type { SupportedUiLocale } from '../../../src/shared/ui-locale'

type OnboardingStep = { title: string; desc: string }

/** The home screen's words: the hosts list, its cards and the empty state. */
export type HomeWords = {
  welcomeBack: string
  desktops: string
  resume: string
  tasks: string
  noTaskSources: string
  openProviderTasks: (provider: string) => string
  accountUsage: string
  systemDefault: string
  chooseAccount: string
  couldNotReadAccounts: (reason: string) => string
  accounts: string
  switchAccount: string
  switchAccountFor: (subtitle: string) => string
  quickActions: string
  pairDesktop: string
  newWorkspace: string
  createWorkspaceOn: string
  agentsSpawned: string
  agentTime: string
  prsCreated: string
  connectYourDesktop: string
  connectBody: string
  howItWorks: string
  steps: readonly OnboardingStep[]
  removeHost: string
  removeHostMessage: (name: string) => string
  remove: string
  reconnect: string
  connect: string
  disconnect: string
  editHost: string
  couldNotRemoveHost: string
  couldNotCheckPairing: string
  tryAgain: string
  // The host card.
  openHost: (name: string) => string
  actionsFor: (name: string) => string
  pairingInvalid: string
  pairingUnavailable: string
  needsYou: (count: number) => string
  updateDesktopHint: string
  rePairHint: string
  unlockHint: string
  via: string
  members: (count: number) => string
  working: (count: number) => string
  lastKnown: string
  lastSeen: (time: string) => string
  worktrees: (count: number) => string
  active: (count: number) => string
  worktreeListUnavailable: string
  // Connection states, keyed by the English label the classifier gives.
  connection: Record<string, string>
}

const ENGLISH: HomeWords = {
  welcomeBack: 'Welcome back',
  desktops: 'Desktops',
  resume: 'Resume',
  tasks: 'Tasks',
  noTaskSources: 'No task sources connected',
  openProviderTasks: (provider) => `Open ${provider} tasks`,
  accountUsage: 'Account usage',
  systemDefault: 'System default',
  chooseAccount: 'Choose an account',
  couldNotReadAccounts: (reason) => `Could not read accounts — ${reason}`,
  accounts: 'Accounts',
  switchAccount: 'Switch account',
  switchAccountFor: (subtitle) => `Switch account — ${subtitle}`,
  quickActions: 'Quick Actions',
  pairDesktop: 'Pair Desktop',
  newWorkspace: 'New Workspace',
  createWorkspaceOn: 'Create Workspace On',
  agentsSpawned: 'Agents spawned',
  agentTime: 'Agent time',
  prsCreated: 'PRs created',
  connectYourDesktop: 'Connect your desktop',
  connectBody:
    'Pair with Orca Lab on your computer to check on your agents, jump into any terminal, and drive work from your phone.',
  howItWorks: 'How it works',
  steps: [
    {
      title: 'Open Orca Lab desktop',
      desc: 'Go to Settings → Mobile and generate a pairing QR code.'
    },
    {
      title: 'Scan the code',
      desc: 'Tap the button above to open the scanner. Point at the QR code on your screen.'
    },
    {
      title: "You're connected",
      desc: 'Your desktop will appear here. Everything is encrypted end-to-end.'
    }
  ],
  removeHost: 'Remove Host',
  removeHostMessage: (name) => `Remove "${name}"? You can re-pair later.`,
  remove: 'Remove',
  reconnect: 'Reconnect',
  connect: 'Connect',
  disconnect: 'Disconnect',
  editHost: 'Edit host',
  couldNotRemoveHost: 'Could not remove host',
  couldNotCheckPairing: 'Could not check pairing',
  tryAgain: 'Please try again.',
  openHost: (name) => `Open ${name}`,
  actionsFor: (name) => `Actions for ${name}`,
  pairingInvalid: 'Pairing invalid',
  pairingUnavailable: 'Pairing temporarily unavailable',
  needsYou: (count) => `${count} needs you`,
  updateDesktopHint: 'Update desktop Orca Lab and sign in to connect from anywhere',
  rePairHint: 'Tap to re-pair with your desktop',
  unlockHint: 'Unlock your phone, then tap to retry',
  via: 'via',
  members: (count) => (count === 1 ? '1 member' : `${count} members`),
  working: (count) => `${count} working`,
  lastKnown: 'Last known:',
  lastSeen: (time) => `last seen ${time}`,
  worktrees: (count) => `${count} worktree${count === 1 ? '' : 's'}`,
  active: (count) => `${count} active`,
  worktreeListUnavailable: 'Worktree list unavailable',
  connection: {}
}

const SPANISH: HomeWords = {
  welcomeBack: 'Hola de nuevo',
  desktops: 'Escritorios',
  resume: 'Reanudar',
  tasks: 'Tareas',
  noTaskSources: 'Ninguna fuente de tareas conectada',
  openProviderTasks: (provider) => `Abrir tareas de ${provider}`,
  accountUsage: 'Uso de cuentas',
  systemDefault: 'Predeterminado del sistema',
  chooseAccount: 'Elige una cuenta',
  couldNotReadAccounts: (reason) => `No se pudieron leer las cuentas — ${reason}`,
  accounts: 'Cuentas',
  switchAccount: 'Cambiar de cuenta',
  switchAccountFor: (subtitle) => `Cambiar de cuenta — ${subtitle}`,
  quickActions: 'Acciones rápidas',
  pairDesktop: 'Emparejar escritorio',
  newWorkspace: 'Nuevo espacio de trabajo',
  createWorkspaceOn: 'Crear espacio de trabajo en',
  agentsSpawned: 'Agentes lanzados',
  agentTime: 'Tiempo de agentes',
  prsCreated: 'PRs creados',
  connectYourDesktop: 'Conecta tu escritorio',
  connectBody:
    'Empareja Orca Lab en tu computadora para ver a tus agentes, entrar en cualquier terminal y llevar el trabajo desde el teléfono.',
  howItWorks: 'Cómo funciona',
  steps: [
    {
      title: 'Abre Orca Lab en el escritorio',
      desc: 'Ve a Ajustes → Móvil y genera un código QR de emparejamiento.'
    },
    {
      title: 'Escanea el código',
      desc: 'Toca el botón de arriba para abrir el escáner. Apunta al código QR de tu pantalla.'
    },
    {
      title: 'Conexión lista',
      desc: 'Tu escritorio aparecerá aquí. Todo va cifrado de extremo a extremo.'
    }
  ],
  removeHost: 'Quitar host',
  removeHostMessage: (name) => `¿Quitar "${name}"? Puedes volver a emparejarlo después.`,
  remove: 'Quitar',
  reconnect: 'Reconectar',
  connect: 'Conectar',
  disconnect: 'Desconectar',
  editHost: 'Editar host',
  couldNotRemoveHost: 'No se pudo quitar el host',
  couldNotCheckPairing: 'No se pudo comprobar el emparejamiento',
  tryAgain: 'Inténtalo de nuevo.',
  openHost: (name) => `Abrir ${name}`,
  actionsFor: (name) => `Acciones de ${name}`,
  pairingInvalid: 'Emparejamiento no válido',
  pairingUnavailable: 'Emparejamiento no disponible por ahora',
  needsYou: (count) => (count === 1 ? '1 te necesita' : `${count} te necesitan`),
  updateDesktopHint:
    'Actualiza Orca Lab en el escritorio e inicia sesión para conectarte desde cualquier lugar',
  rePairHint: 'Toca para volver a emparejar con tu escritorio',
  unlockHint: 'Desbloquea el teléfono y toca para reintentar',
  via: 'por',
  members: (count) => (count === 1 ? '1 miembro' : `${count} miembros`),
  working: (count) => `${count} trabajando`,
  lastKnown: 'Último dato:',
  lastSeen: (time) => `visto a las ${time}`,
  worktrees: (count) => `${count} worktree${count === 1 ? '' : 's'}`,
  active: (count) => (count === 1 ? '1 activo' : `${count} activos`),
  worktreeListUnavailable: 'Lista de worktrees no disponible',
  connection: {
    Connected: 'Conectado',
    Disconnected: 'Desconectado',
    'Connecting…': 'Conectando…',
    'Reconnecting…': 'Reconectando…',
    "Can't connect": 'No se puede conectar',
    "Can't reach desktop": 'No se alcanza el escritorio',
    'Pairing invalid — re-pair with your desktop':
      'Emparejamiento no válido — vuelve a emparejar con tu escritorio',
    'check Tailscale': 'revisa Tailscale',
    'Orca Relay': 'Orca Relay',
    'Direct · LAN': 'Directo · LAN',
    'Direct · Tailscale': 'Directo · Tailscale'
  }
}

const WORDS: Record<SupportedUiLocale, HomeWords> = { en: ENGLISH, es: SPANISH }

export const homeWordsOf = (locale: SupportedUiLocale): HomeWords => WORDS[locale]

/** A connection label in the given language; one the table does not know stays as it came. */
export const connectionLabelOf = (label: string, locale: SupportedUiLocale): string =>
  WORDS[locale].connection[label] ?? label
