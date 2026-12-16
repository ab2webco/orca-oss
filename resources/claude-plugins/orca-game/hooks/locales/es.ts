import type { GameCatalog } from '../game-strings'

const plural = (count: number, one: string, many: string): string =>
  `${count} ${count === 1 ? one : many}`

export const ES: GameCatalog = {
  text: {
    panel: 'Panel',
    refresh: 'Actualizar',
    pet: 'Mimar',
    advisor: 'Consejero',
    close: 'Cerrar',
    view: 'Ver',
    fleet: 'Flota',
    team: 'Equipo',
    loading: 'cargando…',
    refreshing: '(actualizando)',
    unavailable: 'orca game state no disponible',
    lead: 'líder',
    needsYou: 'Te necesitan:',
    briefReceived: 'Instrucciones recibidas',
    leadWatchNotices: (reports, alerts) =>
      `Equipo Orca: ${[
        ...(reports > 0 ? [plural(reports, 'informe', 'informes')] : []),
        ...(alerts > 0 ? [plural(alerts, 'aviso', 'avisos')] : [])
      ].join(', ')}`,
    leadWatchHeld: (count, time, reason) =>
      `Equipo Orca: ${plural(count, 'línea', 'líneas')} del watch en espera ${time}, ${
        reason === 'turn'
          ? 'hasta que termine este turno'
          : reason === 'draft'
            ? 'retenidas por texto en la caja del prompt'
            : 'Claude Code no le responde al mod'
      }`,
    teammates: (count) => `Equipo: ${plural(count, 'compañero', 'compañeros')}`,
    working: (count) => `${count} trabajando`,
    idle: (count) => plural(count, 'inactivo', 'inactivos'),
    done: (count) => plural(count, 'terminado', 'terminados'),
    waiting: (count) => plural(count, 'te espera', 'te esperan'),
    agentStates: {
      working: 'trabajando',
      idle: 'inactivo',
      done: 'terminado',
      waiting: '! esperando',
      orchestrating: 'orquestando'
    },
    reviewStates: { open: 'abierto', draft: 'borrador', merged: 'mergeado', closed: 'cerrado' },
    ciWords: {
      success: 'en verde',
      failure: 'fallando',
      pending: 'en curso',
      neutral: 'neutral',
      none: 'sin resultado'
    },
    merged: (review) => `${review} mergeado`,
    ciGreen: (review) => `${review}: CI en verde`,
    perfectMerge: (review) => `${review}: merge perfecto`,
    memberLaunched: (member) => `${member} en marcha`,
    questDescription:
      'Modo quest, forma corta de /orca-game:quest: un Claude animado, respuestas encabezadas por fase y pasos de herramientas en una línea',
    questModesHelp:
      '/orca-game:mode on|zen|off: off lo muestra todo, on encabeza las respuestas y junta las filas de herramientas en una línea, zen también oculta las notas de trabajo; flat se lee como on. /orca-game:render y /orca-game:view siguen leyendo y guardando sus ajustes. /orca-game:state muestra todo el estado del juego. /quest es la forma corta, que también funciona a mitad de un turno. El equipo, su escena y el arcade están en el panel de Equipo.',
    questShown: (mode) => `Quest: ${mode}.`,
    questInPanel:
      'Ya no hay demo; el arcade se juega en el panel de Equipo cuando un merge perfecto guarda una partida.',
    unknownMode: (asked) =>
      `Modo desconocido "${asked}". Usa /orca-game:mode on, /orca-game:mode zen, /orca-game:mode flat, /orca-game:mode off o /orca-game:demo.`,
    questRenderShown: (render) => `Render: ${render}.`,
    sessionOverride: (value, configured, source) =>
      `${value} (solo esta sesión; la configuración del proyecto es ${configured}${source ? `, de ${source}` : ''})`,
    unknownRender: (asked) =>
      `Render desconocido "${asked}". Usa /orca-game:render classic, hd o hd-compact.`,
    todo: (count) => `Por hacer ${count}`,
    sentToLead: (label) => `Enviado al líder: ${label}`,
    couldNotSend: (label) => `No se pudo enviar ${label}`,
    qa: (count) => `QA ${count}`,
    leadActions: {
      wave: 'Ola',
      status: 'Estado',
      push: 'Reactivar',
      sweep: 'Barrer',
      stop: 'Detener'
    },
    actionCommandDescription: (label) => `Acción de Orca: ${label}`,
    actionCommandRefused: (command) =>
      `/${command} ya lo usa otro comando; usa su botón en la banda o en el Panel`,
    actionCommandGone: (command) => `/${command} ya no es una acción de este proyecto`,
    limited: (backIn) => (backIn === null ? 'limitado' : `limitado · vuelve en ${backIn}`),
    remoteHost: (host, answering) => (answering ? `en ${host}` : `${host} no responde`)
  },
  art: {
    needsYou: '¡te necesita!',
    lead: 'Líder',
    level: 'Nv',
    xp: 'XP',
    reading: 'Leyendo',
    editing: 'Editando',
    writing: 'Escribiendo',
    runningCommand: 'Ejecutando un comando',
    searchingCode: 'Buscando en el código',
    delegating: (what) => `Delegando: ${what}`,
    anAgent: 'un agente',
    researchingWeb: 'Investigando en la web',
    running: (what) => `Ejecutando ${what}`,
    aSkill: 'una skill',
    using: (what) => `Usando ${what}`,
    says: { working: 'trabajando', idle: 'inactivo', done: 'terminado', waiting: 'esperando' }
  }
}
