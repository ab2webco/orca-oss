import { describe, expect, it } from 'vitest'

import { parseGameState } from '../hooks/game-state'

const GB = 1024 ** 3
const imac = {
  host: 'imac',
  running: 2,
  status: 'ok' as const,
  cpuCoreCount: 4,
  totalMemory: 52 * GB,
  availableMemory: 4.9 * GB,
  loadAverage1m: 3.8
}
const local = { ...imac, host: 'local', running: 3, cap: 4, cpuCoreCount: 10, totalMemory: 16 * GB }
const silent = { host: 'm1', running: 1, status: 'unreachable' as const }

const hostsOf = (hostCapacity: unknown) =>
  parseGameState(JSON.stringify({ agents: [], hostCapacity }))?.hostCapacity

describe('host capacity', () => {
  it('keeps each host Orca publishes, drops a malformed one and a malformed cap', () => {
    expect(
      hostsOf([
        local,
        imac,
        silent,
        { host: 'x' },
        { ...imac, cpuCoreCount: 'four' },
        { ...imac, host: 'mini', cap: 'six' }
      ])
    ).toEqual([local, imac, silent, { ...imac, host: 'mini' }])
    expect(hostsOf('lots')).toBeUndefined()
    expect(parseGameState(JSON.stringify({ agents: [] }))?.hostCapacity).toBeUndefined()
  })
})
