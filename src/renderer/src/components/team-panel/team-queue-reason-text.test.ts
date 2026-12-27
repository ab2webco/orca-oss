import { describe, expect, it, vi } from 'vitest'
import es from '@/i18n/locales/es.json'

// Why the Spanish catalog: the owner read the queued line in Spanish, with an English reason in it.
vi.mock('@/i18n/i18n', () => ({
  translate: (key: string, fallback: string, options?: Record<string, unknown>) => {
    const found = key
      .split('.')
      .reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], es)
    const text = typeof found === 'string' ? found : fallback
    return text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? ''))
  }
}))

const { teamMemberStatusOf } = await import('./team-agent-status')
const { teamQueueReasonText } = await import('./team-queue-reason-text')

const queued = (waitingOn: string) =>
  teamMemberStatusOf({
    status: 'idle',
    condition: 'queued',
    needsYou: false,
    ask: null,
    liveAction: null,
    pr: null,
    queue: { position: 2, waitingOn }
  })

// ORCA-1783: a queued member read "esperando a memory pressure: 3.1 GB free, …" and was cut off.
describe('a queued member line in Spanish', () => {
  it('names what it waits on in Spanish and short', () => {
    expect(queued('memory pressure: 3.1 GB free, a setup needs 4.0 GB').line).toBe(
      'En cola #2 · espera memoria libre'
    )
    expect(queued('memory pressure: macOS reports critical').line).toBe(
      'En cola #2 · espera memoria libre'
    )
    expect(queued('the setup slot, held by Biscuit · ORCA-1142').line).toBe(
      'En cola #2 · espera la preparación de Biscuit · ORCA-1142'
    )
    expect(queued('the setup before it').line).toBe('En cola #2 · espera la preparación anterior')
    expect(queued('another setup').line).toBe('En cola #2 · espera otra preparación')
  })

  it('keeps a reason it does not know as the host sent it', () => {
    expect(teamQueueReasonText('a STOP set by the owner')).toBe('a STOP set by the owner')
  })
})
