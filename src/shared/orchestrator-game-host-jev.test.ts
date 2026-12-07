import { describe, expect, it } from 'vitest'
import { formatGameHostCapacity, gameHostMachineOf } from './orchestrator-game-host-capacity'
import { gameHostJevOf, gameHostJevRoutes, gameHostJevText } from './orchestrator-game-host-jev'

const GB = 1024 ** 3
const machine = { cpuCoreCount: 8, totalMemory: 16 * GB, availableMemory: 8 * GB, loadAverage1m: 1 }

describe('gameHostJevOf (ORCA-1606)', () => {
  it('reads a host with no Jev, and one with its router off, measuring or on', () => {
    expect(gameHostJevOf({ installed: false })).toEqual({ installed: false })
    for (const router of ['off', 'shadow', 'active'] as const) {
      expect(gameHostJevOf({ installed: true, router })).toEqual({ installed: true, router })
    }
  })

  it('is unknown for an older host or a shape it cannot trust, never "no Jev"', () => {
    expect(gameHostJevOf(undefined)).toBeUndefined()
    expect(gameHostJevOf({ installed: true })).toBeUndefined()
    expect(gameHostJevOf({ installed: true, router: 'measure' })).toBeUndefined()
    expect(gameHostJevOf({ installed: 'yes', router: 'active' })).toBeUndefined()
  })

  it('routes only when installed with its router on', () => {
    expect(gameHostJevRoutes({ installed: true, router: 'active' })).toBe(true)
    expect(gameHostJevRoutes({ installed: true, router: 'shadow' })).toBe(false)
    expect(gameHostJevRoutes({ installed: false })).toBe(false)
  })
})

describe('Jev in a host row', () => {
  it('keeps the Jev diagnostics.memory carries and drops one it cannot read', () => {
    const jev = { installed: true, router: 'off' }
    expect(gameHostMachineOf({ ...machine, jev })?.jev).toEqual(jev)
    expect(gameHostMachineOf({ ...machine, jev: { router: 'off' } })).not.toHaveProperty('jev')
    expect(gameHostMachineOf(machine)).not.toHaveProperty('jev')
  })

  it('prints each host its own Jev in game fleet, and nothing for an older host', () => {
    expect(
      formatGameHostCapacity([
        { host: 'local', running: 1, cap: 4, status: 'ok', ...machine, jev: { installed: false } },
        {
          host: 'imac',
          running: 2,
          status: 'ok',
          ...machine,
          jev: { installed: true, router: 'active' }
        },
        { host: 'm1', running: 0, status: 'ok', ...machine }
      ])
    ).toEqual([
      'Hosts:',
      '  local  1/4 running · 8 cores · 8.0 of 16 GB free · load 1.0 · no jev',
      '  imac   2 running · 8 cores · 8.0 of 16 GB free · load 1.0 · jev router on',
      '  m1     0 running · 8 cores · 8.0 of 16 GB free · load 1.0'
    ])
    expect(gameHostJevText({ installed: true, router: 'shadow' })).toBe('jev router measuring')
  })
})
