import { describe, expect, it } from 'vitest'
import { formatGameHostCapacity, gameHostMachineOf } from './orchestrator-game-host-capacity'
import {
  gameHostAdvisorOf,
  gameHostAdvisorRoutes,
  gameHostAdvisorText
} from './orchestrator-game-host-advisor'
import type { HostAdvisor } from './process-stats-types'

const GB = 1024 ** 3
const machine = { cpuCoreCount: 8, totalMemory: 16 * GB, availableMemory: 8 * GB, loadAverage1m: 1 }
const advisor = (over: Partial<HostAdvisor> = {}): HostAdvisor => ({
  installed: true,
  router: 'active',
  hooks: 'none',
  ...over
})

describe('gameHostAdvisorOf (ORCA-1606)', () => {
  it('reads the mod, its router switch and where its Agent hooks are', () => {
    expect(gameHostAdvisorOf({ installed: false, router: 'off', hooks: 'global' })).toEqual({
      installed: false,
      router: 'off',
      hooks: 'global'
    })
  })

  it('is unknown for an older host or a shape it cannot trust, never "no advisor"', () => {
    expect(gameHostAdvisorOf(undefined)).toBeUndefined()
    expect(gameHostAdvisorOf({ installed: true, router: 'active' })).toBeUndefined()
    expect(gameHostAdvisorOf({ installed: true, router: 'measure', hooks: 'none' })).toBeUndefined()
    expect(gameHostAdvisorOf({ installed: 'yes', router: 'active', hooks: 'none' })).toBeUndefined()
  })
})

describe('gameHostAdvisorRoutes', () => {
  it('routes with the mod and its router on, and with no hooks', () => {
    expect(gameHostAdvisorRoutes(advisor())).toBe(true)
    expect(gameHostAdvisorRoutes(advisor({ router: 'shadow' }))).toBe(false)
  })

  it('routes on its Agent hooks alone: no mod, or a router turned off', () => {
    expect(gameHostAdvisorRoutes(advisor({ installed: false, hooks: 'global' }))).toBe(true)
    expect(gameHostAdvisorRoutes(advisor({ router: 'off', hooks: 'accounts' }))).toBe(true)
    expect(gameHostAdvisorRoutes(advisor({ installed: false, router: 'off' }))).toBe(false)
  })
})

describe('the advisor in a host row', () => {
  it('keeps the advisor diagnostics.memory carries and drops one it cannot read', () => {
    expect(gameHostMachineOf({ ...machine, advisor: advisor() })?.advisor).toEqual(advisor())
    expect(gameHostMachineOf({ ...machine, advisor: { router: 'off' } })).not.toHaveProperty(
      'advisor'
    )
    expect(gameHostMachineOf(machine)).not.toHaveProperty('advisor')
  })

  it('prints each host whether its advisor routes and why, and nothing for an older host', () => {
    const none = advisor({ installed: false, router: 'off' })
    const hooksOnly = advisor({ router: 'off', hooks: 'global' })
    expect(
      formatGameHostCapacity([
        { host: 'local', running: 1, cap: 4, status: 'ok', ...machine, advisor: none },
        { host: 'imac', running: 2, status: 'ok', ...machine, advisor: hooksOnly },
        { host: 'm1', running: 0, status: 'ok', ...machine }
      ])
    ).toEqual([
      'Hosts:',
      '  local  1/4 running · 8 cores · 8.0 of 16 GB free · load 1.0 · no advisor',
      '  imac   2 running · 8 cores · 8.0 of 16 GB free · load 1.0 · advisor routing (router off, hooks global)',
      '  m1     0 running · 8 cores · 8.0 of 16 GB free · load 1.0'
    ])
    expect(gameHostAdvisorText(advisor({ router: 'shadow' }))).toBe(
      'advisor not routing (router measuring, no hooks)'
    )
    expect(gameHostAdvisorText(advisor({ installed: false, hooks: 'both' }))).toBe(
      'advisor routing (no mod, hooks global+accounts)'
    )
  })
})
