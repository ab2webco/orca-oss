import { describe, expect, it } from 'vitest'
import { classifyConnection, verdictDisplayLabel } from '../transport/connection-health'
import { mobileConnectionPathLabel } from '../transport/mobile-connection-path-label'
import type { ConnectionState } from '../transport/types'
import { hostLastKnownTeamParts, hostTeamLineParts } from '../hosts/host-team-line'
import { hostLastSeenLabel } from '../hosts/host-last-seen'
import { homeHostWorktreeSummary } from '../worktree/home-worktree-info'
import { homeWordsOf } from './home-words'
import { hostScreenWordsOf } from './host-screen-words'

const NOW = 1_800_000_000_000
const STATES: ConnectionState[] = [
  'connected',
  'disconnected',
  'connecting',
  'handshaking',
  'reconnecting',
  'auth-failed'
]

function everyVerdict() {
  return STATES.flatMap((state) =>
    [0, 3, 50].flatMap((reconnectAttempts) =>
      [null, NOW - 1000, NOW - 86_400_000].flatMap((lastConnectedAt) =>
        ['192.168.1.4:6768', '100.64.0.1:6768'].map((endpoint) =>
          classifyConnection({ state, reconnectAttempts, lastConnectedAt, endpoint, nowMs: NOW })
        )
      )
    )
  )
}

describe('home words in Spanish', () => {
  it('names every connection state the classifier can give, hint included', () => {
    const labels = new Set(everyVerdict().map((verdict) => verdictDisplayLabel(verdict, 'es')))
    expect([...labels].sort()).toEqual([
      'Conectado',
      'Conectando…',
      'Desconectado',
      'Emparejamiento no válido — vuelve a emparejar con tu escritorio',
      'No se alcanza el escritorio',
      'No se alcanza el escritorio — revisa Tailscale',
      'No se puede conectar',
      'No se puede conectar — revisa Tailscale',
      'Reconectando…'
    ])
  })

  it('keeps every English label as the classifier gives it', () => {
    for (const verdict of everyVerdict()) {
      expect(verdictDisplayLabel(verdict, 'en')).toBe(verdictDisplayLabel(verdict))
    }
    expect(verdictDisplayLabel({ kind: 'normal', label: 'Connected' })).toBe('Connected')
  })

  it("names the host card's path, team, worktrees and last seen", () => {
    expect(mobileConnectionPathLabel('lan', 'es')).toBe('Directo · LAN')
    expect(mobileConnectionPathLabel('relay', 'es')).toBe('Orca Relay')
    expect(hostTeamLineParts({ members: 5, working: 3, needsYou: 4 }, 'es')).toEqual([
      '5 miembros',
      '3 trabajando'
    ])
    expect(hostLastKnownTeamParts({ members: 1, working: 0, needsYou: 0 }, 'es')).toEqual([
      'Último dato:',
      '1 miembro'
    ])
    const info = { totalWorktrees: 4, activeCount: 3, countsProvenAt: NOW } as never
    expect(homeHostWorktreeSummary(info, NOW, 'es')).toBe('4 worktrees · 3 activos')
    expect(homeHostWorktreeSummary(info, NOW)).toBe('4 worktrees · 3 active')
    expect(hostLastSeenLabel(new Date(2026, 11, 13, 9, 5).getTime(), 'es')).toBe(
      'visto a las 09:05'
    )
    expect(homeWordsOf('es').needsYou(1)).toBe('1 te necesita')
    expect(homeWordsOf('es').needsYou(4)).toBe('4 te necesitan')
  })

  it('gives the host screen its switch, menus and Lead heading', () => {
    const es = hostScreenWordsOf('es')
    expect([es.team, es.workspaces, es.addMember, es.newWorkspace, es.inbox]).toEqual([
      'Equipo',
      'Espacios de trabajo',
      'Agregar miembro…',
      'Nuevo espacio de trabajo',
      'Bandeja'
    ])
    expect(es.leadsHeading(1)).toBe('Líder')
    expect(es.leadsHeading(2)).toBe('Líderes · 2')
    expect(hostScreenWordsOf('en').leadsHeading(1)).toBe('Lead')
  })
})
