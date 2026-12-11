// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TeamMachine, TeamPanelModel } from '../../../../shared/team-panel-model-types'
import { TeamPanelMachinesTab } from './team-panel-machines-tab'

vi.mock('@/i18n/i18n', () => ({
  getIntlLocale: () => 'en-US',
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    Object.entries(options ?? {}).reduce(
      (text, [name, value]) => text.replace(`{{${name}}}`, String(value)),
      fallback
    )
}))

const NOW = 10_000_000
const retryConnectionsNow = vi.fn(async () => {})
const connect = vi.fn(async () => ({ ok: true, result: {} }))
let root: Root | null = null

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(NOW)
  retryConnectionsNow.mockClear()
  connect.mockClear()
  ;(window as unknown as { api: unknown }).api = {
    runtimeEnvironments: { retryConnectionsNow, connect }
  }
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  document.body.replaceChildren()
  vi.useRealTimers()
})

const offline = (
  name: string,
  lastSeenAt: number | null,
  environmentId: string | null = `env_${name}`
): TeamMachine => ({
  host: { kind: 'remote', name, environmentId, reachable: false },
  running: 0,
  cap: null,
  status: 'attention',
  launch: { kind: 'ready' },
  reading: { kind: 'unreachable', lastSeenAt }
})

function rowOf(machine: TeamMachine, kind: 'team' | 'solo' = 'team'): HTMLElement {
  const container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
  const model = { kind, members: [] } as unknown as TeamPanelModel
  act(() =>
    root?.render(<TeamPanelMachinesTab value={[machine]} model={model} selectTab={() => {}} />)
  )
  return container.querySelector(
    `[data-team-machine="${machine.host.kind === 'remote' ? machine.host.name : 'local'}"]`
  )!
}

// ORCA-1148 (P7): V30's offline card, 'Sin conexión', its last signal and Reconectar.
describe('Machines: an offline host', () => {
  it('says when it last answered and offers to reconnect', () => {
    const row = rowOf(offline('m1', NOW - 4 * 60_000))

    expect(row.querySelector('[data-team-machine-status]')?.textContent).toContain('Offline')
    expect(row.querySelector('[data-team-machine-last-signal]')?.textContent).toBe(
      'Last signal 4 min ago'
    )
    act(() => row.querySelector<HTMLButtonElement>('[data-team-machine-reconnect]')!.click())
    // Why this host only: a card's Reconnect must not redial every paired host (ORCA-1652).
    expect(connect).toHaveBeenCalledWith(expect.objectContaining({ selector: 'env_m1' }))
    expect(retryConnectionsNow).not.toHaveBeenCalled()
  })

  it('redials every host when the card does not know its environment', () => {
    const row = rowOf(offline('nas', null, null))

    act(() => row.querySelector<HTMLButtonElement>('[data-team-machine-reconnect]')!.click())
    expect(retryConnectionsNow).toHaveBeenCalledTimes(1)
    expect(connect).not.toHaveBeenCalled()
  })

  it('counts hours past the first hour', () => {
    const row = rowOf(offline('m1', NOW - 3 * 3_600_000))
    expect(row.querySelector('[data-team-machine-last-signal]')?.textContent).toBe(
      'Last signal 3 h ago'
    )
  })

  it('prints no time Orca never saw', () => {
    const row = rowOf(offline('m1', null))

    expect(row.querySelector('[data-team-machine-last-signal]')).toBeNull()
    expect(row.textContent).not.toMatch(/ago/)
    expect(row.querySelector('[data-team-machine-reconnect]')).not.toBeNull()
  })

  it("offers reconnect for a team's host even when no member says its environment", () => {
    const row = rowOf(offline('nas', null, null))
    expect(row.querySelector('[data-team-machine-reconnect]')).not.toBeNull()
  })

  it('offers no reconnect for a solo SSH target, which has no Orca to dial', () => {
    const row = rowOf(offline('box', NOW - 60_000, null), 'solo')
    expect(row.querySelector('[data-team-machine-reconnect]')).toBeNull()
    expect(row.querySelector('[data-team-machine-last-signal]')?.textContent).toBe(
      'Last signal 1 min ago'
    )
  })
})
