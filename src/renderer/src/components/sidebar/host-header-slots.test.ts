import { describe, expect, it, vi } from 'vitest'
import type { TeamMachine } from '../../../../shared/team-panel-model-types'

vi.mock('@/store', () => ({ useAppStore: vi.fn() }))

import { hostHeaderSlotsOf } from './host-header-slots'

function machine(host: TeamMachine['host'], running: number, cap: number | null = 5): TeamMachine {
  return {
    host,
    running,
    cap,
    status: 'working',
    reading: { kind: 'unread' },
    launch: { kind: 'ready' }
  }
}

const remote = (name: string, environmentId: string | null): TeamMachine['host'] => ({
  kind: 'remote',
  name,
  environmentId,
  reachable: true
})

describe('hostHeaderSlotsOf', () => {
  it('finds a paired host by the environment id a member on it carries', () => {
    const machines = [machine({ kind: 'local' }, 1, 4), machine(remote('m1', 'env-m1'), 2)]

    expect(hostHeaderSlotsOf(machines, 'env-m1', 'renamed')).toEqual({ running: 2, cap: 5 })
  })

  it('finds a paired host with no member on it by its saved environment name', () => {
    const machines = [machine(remote('m1', null), 0, 3)]

    expect(hostHeaderSlotsOf(machines, 'env-m1', 'm1')).toEqual({ running: 0, cap: 3 })
  })

  it('never takes another environment that only shares the name', () => {
    const machines = [machine(remote('m1', 'env-other'), 2)]

    expect(hostHeaderSlotsOf(machines, 'env-m1', 'm1')).toBeNull()
  })

  it('is null when the host publishes no cap, or the lead publishes no machines', () => {
    expect(hostHeaderSlotsOf([machine(remote('m1', 'env-m1'), 2, null)], 'env-m1', 'm1')).toBeNull()
    expect(hostHeaderSlotsOf(null, 'env-m1', 'm1')).toBeNull()
  })
})
