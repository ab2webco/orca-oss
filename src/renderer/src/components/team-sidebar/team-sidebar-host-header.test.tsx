// @vitest-environment happy-dom

import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamMachine, TeamMemberCard } from '../../../../shared/team-panel-model-types'
import { TeamSidebarHostHeader } from './team-sidebar-host-header'

const openTeamMachines = vi.fn()
vi.mock('./team-machines-open', () => ({
  openTeamMachines: (key: string | null) => openTeamMachines(key)
}))
import type { TeamSidebarHostGroup } from './team-sidebar-model'

const GB = 1024 ** 3

const machine = (over: Partial<TeamMachine> = {}): TeamMachine => ({
  host: { kind: 'remote', name: 'iMac', environmentId: null, reachable: true },
  running: 1,
  cap: 4,
  // Why working: a host with a member process alive reads working, even when that member idles.
  status: 'working',
  launch: { kind: 'ready' },
  reading: {
    kind: 'ok',
    cpuCoreCount: 8,
    totalMemory: 32 * GB,
    availableMemory: 24 * GB,
    loadAverage1m: 1,
    cpuUsagePercent: 20,
    workspaceDiskTotal: 500 * GB,
    workspaceDiskFree: 300 * GB
  },
  ...over
})

const group = (status: TeamMemberCard['status'], reachable = true): TeamSidebarHostGroup => ({
  key: 'remote:iMac',
  label: 'iMac',
  reachable,
  members: [{ status } as TeamMemberCard]
})

const mark = (view: ReturnType<typeof render>): Element | null =>
  view.container.querySelector('[data-team-sidebar-host-mark]')

afterEach(cleanup)

// Why: the owner read the host headers' blue arc as loading or working while every member idled.
describe('TeamSidebarHostHeader', () => {
  it('shows a static dot, never a spinner, while every member there is idle', () => {
    const view = render(<TeamSidebarHostHeader group={group('idle')} machine={machine()} />)

    expect(view.container.querySelector('[data-status-glyph="spinner"]')).toBeNull()
    expect(mark(view)?.getAttribute('data-team-sidebar-host-mark')).toBe('online')
    expect(mark(view)?.getAttribute('data-status-tone')).toBe('success')
  })

  it('reads loaded when the host is short on memory, and offline when it cannot be reached', () => {
    const tight = machine({
      reading: {
        ...(machine().reading as Extract<TeamMachine['reading'], { kind: 'ok' }>),
        availableMemory: 0.5 * GB
      }
    })
    const loaded = render(<TeamSidebarHostHeader group={group('idle')} machine={tight} />)
    expect(mark(loaded)?.getAttribute('data-team-sidebar-host-mark')).toBe('loaded')
    expect(mark(loaded)?.getAttribute('data-status-tone')).toBe('warning')
    cleanup()

    const gone = render(
      <TeamSidebarHostHeader
        group={group('idle', false)}
        machine={machine({ reading: { kind: 'unreachable', lastSeenAt: null } })}
      />
    )
    expect(mark(gone)?.getAttribute('data-team-sidebar-host-mark')).toBe('offline')
    expect(mark(gone)?.getAttribute('data-status-tone')).toBe('idle')
  })

  it("opens its machine's card on the Machines page, and holds no gauges of its own", () => {
    openTeamMachines.mockClear()
    const view = render(<TeamSidebarHostHeader group={group('idle')} machine={machine()} />)

    fireEvent.click(view.container.querySelector('[data-team-sidebar-host-open]')!)

    expect(openTeamMachines).toHaveBeenCalledWith('remote:iMac')
    expect(view.container.querySelector('[data-team-sidebar-host-card]')).toBeNull()
  })

  it('offers no menu on this machine, which has nothing to reconnect', () => {
    const local = { ...group('idle'), key: 'local', label: 'This Mac' }
    const view = render(
      <TeamSidebarHostHeader group={local} machine={machine({ host: { kind: 'local' } })} />
    )

    expect(view.container.querySelector('[data-team-sidebar-host-menu]')).toBeNull()
  })
})
