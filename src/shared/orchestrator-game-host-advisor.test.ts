import { describe, expect, it } from 'vitest'
import { formatGameHostCapacity, gameHostMachineOf } from './orchestrator-game-host-capacity'
import {
  gameHostAdvisorOf,
  gameHostAdvisorRoutes,
  gameHostAdvisorText
} from './orchestrator-game-host-advisor'

const GB = 1024 ** 3
const machine = { cpuCoreCount: 8, totalMemory: 16 * GB, availableMemory: 8 * GB, loadAverage1m: 1 }

describe('gameHostAdvisorOf (ORCA-1606)', () => {
  it('reads a host with no Advisor, and one with its router off, measuring or on', () => {
    expect(gameHostAdvisorOf({ installed: false })).toEqual({ installed: false })
    for (const router of ['off', 'shadow', 'active'] as const) {
      expect(gameHostAdvisorOf({ installed: true, router })).toEqual({ installed: true, router })
    }
  })

  it('is unknown for an older host or a shape it cannot trust, never "no Advisor"', () => {
    expect(gameHostAdvisorOf(undefined)).toBeUndefined()
    expect(gameHostAdvisorOf({ installed: true })).toBeUndefined()
    expect(gameHostAdvisorOf({ installed: true, router: 'measure' })).toBeUndefined()
    expect(gameHostAdvisorOf({ installed: 'yes', router: 'active' })).toBeUndefined()
  })

  it('routes only when installed with its router on', () => {
    expect(gameHostAdvisorRoutes({ installed: true, router: 'active' })).toBe(true)
    expect(gameHostAdvisorRoutes({ installed: true, router: 'shadow' })).toBe(false)
    expect(gameHostAdvisorRoutes({ installed: false })).toBe(false)
  })
})

describe('Advisor in a host row', () => {
  it('keeps the Advisor diagnostics.memory carries and drops one it cannot read', () => {
    const advisor = { installed: true, router: 'off' }
    expect(gameHostMachineOf({ ...machine, advisor })?.advisor).toEqual(advisor)
    expect(gameHostMachineOf({ ...machine, advisor: { router: 'off' } })).not.toHaveProperty(
      'advisor'
    )
    expect(gameHostMachineOf(machine)).not.toHaveProperty('advisor')
  })

  it('prints each host its own Advisor in game fleet, and nothing for an older host', () => {
    expect(
      formatGameHostCapacity([
        {
          host: 'local',
          running: 1,
          cap: 4,
          status: 'ok',
          ...machine,
          advisor: { installed: false }
        },
        {
          host: 'imac',
          running: 2,
          status: 'ok',
          ...machine,
          advisor: { installed: true, router: 'active' }
        },
        { host: 'm1', running: 0, status: 'ok', ...machine }
      ])
    ).toEqual([
      'Hosts:',
      '  local  1/4 running · 8 cores · 8.0 of 16 GB free · load 1.0 · no advisor',
      '  imac   2 running · 8 cores · 8.0 of 16 GB free · load 1.0 · advisor router on',
      '  m1     0 running · 8 cores · 8.0 of 16 GB free · load 1.0'
    ])
    expect(gameHostAdvisorText({ installed: true, router: 'shadow' })).toBe(
      'advisor router measuring'
    )
  })
})
