import { describe, expect, it } from 'vitest'
import {
  formatGameHostCapacity,
  gameHostBusyRefusalOf,
  gameHostCapacitiesOf,
  gameHostLowDiskWarningOf,
  gameHostMachineOf,
  gameHostMachineOfSnapshot,
  gameHostMemoryIsLow,
  withGameHostCapacity,
  type GameHostMachine
} from './orchestrator-game-host-capacity'
import type { GameAgent, OrchestratorGameState } from './orchestrator-game-state'

const GB = 1024 ** 3

const member = (paneKey: string, extra: Partial<GameAgent> = {}): GameAgent => ({
  paneKey,
  displayName: paneKey,
  agentType: 'claude',
  state: 'working',
  toolName: null,
  isLeader: false,
  isMember: true,
  ...extra
})

const onImac = (stateKnown = true, gone = false): GameAgent['remote'] => ({
  host: 'imac',
  stateKnown,
  ...(gone ? { gone: true as const } : {})
})

const imac = {
  cpuCoreCount: 4,
  totalMemory: 52 * GB,
  availableMemory: 4.9 * GB,
  loadAverage1m: 3.8
}
const local = {
  cpuCoreCount: 10,
  totalMemory: 16 * GB,
  availableMemory: 9 * GB,
  loadAverage1m: 2.1
}

describe('gameHostMachineOf', () => {
  it('reads the host fields diagnostics.memory carries', () => {
    expect(gameHostMachineOf({ ...imac, freeMemory: 1, usedMemory: 2 })).toEqual(imac)
  })

  it('refuses a reading without cores or memory', () => {
    expect(gameHostMachineOf(null)).toBeNull()
    expect(gameHostMachineOf({ ...imac, cpuCoreCount: 0 })).toBeNull()
    expect(gameHostMachineOf({ ...imac, totalMemory: 'lots' })).toBeNull()
  })

  it('reads a zero load as none, since Windows always reports zero', () => {
    expect(gameHostMachineOf({ ...imac, loadAverage1m: 0 })?.loadAverage1m).toBeNull()
  })

  it('never reports more free memory than the machine has', () => {
    expect(gameHostMachineOf({ ...imac, availableMemory: 99 * GB })?.availableMemory).toBe(52 * GB)
  })

  it('reads the CPU use and workspaces disk a newer host adds, an idle CPU and a full disk included', () => {
    const newer = {
      ...imac,
      cpuUsagePercent: 0,
      workspaceDiskTotal: 500 * GB,
      workspaceDiskFree: 0
    }

    expect(gameHostMachineOf(newer)).toEqual(newer)
  })

  it('leaves out what an older host does not send, so it reads unknown and never zero', () => {
    const machine = gameHostMachineOf(imac)

    expect(machine).not.toHaveProperty('cpuUsagePercent')
    expect(machine).not.toHaveProperty('workspaceDiskTotal')
    expect(machine).not.toHaveProperty('workspaceDiskFree')
  })

  it('drops a CPU or disk figure it cannot trust', () => {
    const machine = gameHostMachineOf({
      ...imac,
      cpuUsagePercent: 140,
      workspaceDiskTotal: 0,
      workspaceDiskFree: 5 * GB
    })

    expect(machine).toEqual(imac)
    expect(
      gameHostMachineOf({ ...imac, workspaceDiskTotal: 5 * GB, workspaceDiskFree: 9 * GB })
    ).toEqual({ ...imac, workspaceDiskTotal: 5 * GB, workspaceDiskFree: 5 * GB })
  })
})

// Why: macOS counts only free pages in its fallback, 0.1 GB on a Mac with 7 GB to spare (ORCA-1836).
describe('a free-pages memory figure', () => {
  const pages = { ...imac, availableMemory: 0.1 * GB, availableMemorySource: 'free-memory' }

  it('reads as unknown, never low, from a macOS or Linux host that fell back to it', () => {
    const machine = gameHostMachineOfSnapshot({ host: pages, processMemoryMetric: 'rss' })

    expect(machine?.availableMemoryUnknown).toBe(true)
    expect(gameHostMemoryIsLow(machine!)).toBe(false)
  })

  it('stays a reading on Windows, where Node reports the available memory', () => {
    const machine = gameHostMachineOfSnapshot({ host: pages, processMemoryMetric: 'working-set' })

    expect(machine).not.toHaveProperty('availableMemoryUnknown')
    expect(gameHostMemoryIsLow(machine!)).toBe(true)
  })

  it('stays a reading when the host read its available memory, or an older one does not say', () => {
    const read = { ...pages, availableMemorySource: 'memory-pressure' }
    const older = { ...imac, availableMemory: 0.1 * GB }

    expect(
      gameHostMachineOfSnapshot({ host: read, processMemoryMetric: 'rss' })
    ).not.toHaveProperty('availableMemoryUnknown')
    expect(
      gameHostMachineOfSnapshot({ host: older, processMemoryMetric: 'rss' })
    ).not.toHaveProperty('availableMemoryUnknown')
  })

  it('is said as memory unknown in `game fleet`, and never refuses a launch', () => {
    const machine = gameHostMachineOfSnapshot({ host: pages, processMemoryMetric: 'rss' })!
    const row = { host: 'paired', running: 0, cap: 2, status: 'ok' as const, ...machine }

    const [, line] = formatGameHostCapacity([row])
    expect(line).toContain('memory unknown')
    expect(line).not.toContain('low memory')
    expect(line).not.toContain('GB free')
    expect(gameHostBusyRefusalOf([row], 'paired', 'ORCA-1')).toBeNull()
    expect(gameHostBusyRefusalOf([{ ...row, cpuUsagePercent: 99 }], 'paired', 'ORCA-1')).toContain(
      'memory unknown'
    )
  })
})

describe('gameHostCapacitiesOf', () => {
  it('lays each host’s machine over its ORCA-888 load, with a cap only where one is published', () => {
    const rows = gameHostCapacitiesOf(
      [
        { host: 'local', reading: { kind: 'ok', machine: local } },
        { host: 'imac', reading: { kind: 'ok', machine: imac } },
        { host: 'm1', reading: { kind: 'unreachable' } },
        { host: 'mini', reading: { kind: 'ok', machine: imac } }
      ],
      [
        { host: 'local', cap: 4, status: 'ok', running: 3, free: 1 },
        { host: 'imac', id: 'env_imac', cap: 6, status: 'ok', running: 2, free: 4 },
        { host: 'm1', id: 'env_m1', cap: 0, status: 'unreachable', running: 0, free: 0 },
        { host: 'mini', id: 'env_mini', cap: 0, status: 'older', running: 1, free: 0 },
        // A member's host with no saved environment, which the reader never dialed.
        { host: 'gone', cap: 0, status: 'unreachable', running: 1, free: 0 }
      ]
    )
    expect(rows).toEqual([
      { host: 'local', running: 3, cap: 4, status: 'ok', ...local },
      { host: 'imac', running: 2, cap: 6, status: 'ok', ...imac },
      { host: 'm1', running: 0, status: 'unreachable' },
      { host: 'mini', running: 1, status: 'ok', ...imac },
      { host: 'gone', running: 1, status: 'unreachable' }
    ])
  })

  // ORCA-1148 (P7): the lead's state says when an offline host last answered.
  it('publishes when an unreachable host last answered, and nothing when it never did', () => {
    const rows = gameHostCapacitiesOf(
      [
        { host: 'm1', reading: { kind: 'unreachable', lastSeenAt: 1_000 } },
        { host: 'mini', reading: { kind: 'unreachable' } }
      ],
      [
        { host: 'm1', id: 'env_m1', cap: 0, status: 'unreachable', running: 0, free: 0 },
        { host: 'mini', id: 'env_mini', cap: 0, status: 'unreachable', running: 0, free: 0 }
      ]
    )
    expect(rows).toEqual([
      { host: 'm1', running: 0, status: 'unreachable', lastSeenAt: 1_000 },
      { host: 'mini', running: 0, status: 'unreachable' }
    ])
    expect(rows[1]).not.toHaveProperty('lastSeenAt')
  })
})

describe('gameHostCapacitiesOf with launches (ORCA-1207)', () => {
  const launches = new Map([
    ['local', { kind: 'unanswered' as const }],
    ['koombea', { kind: 'unregistered' as const, project: 'orca-oss', reason: 'not on koombea' }]
  ])

  it('carries each paired host its launch, and never one for this machine', () => {
    const rows = gameHostCapacitiesOf(
      [
        { host: 'local', reading: { kind: 'ok', machine: local } },
        { host: 'koombea', reading: { kind: 'ok', machine: imac } }
      ],
      [
        { host: 'local', cap: 4, status: 'ok', running: 0, free: 4 },
        { host: 'koombea', id: 'env_k', cap: 6, status: 'ok', running: 0, free: 6 },
        { host: 'm1', id: 'env_m1', cap: 0, status: 'unreachable', running: 0, free: 0 }
      ],
      launches
    )
    expect(rows.map((one) => [one.host, one.launch])).toEqual([
      ['local', undefined],
      ['koombea', launches.get('koombea')],
      ['m1', undefined]
    ])
    expect(rows[0]).not.toHaveProperty('launch')
  })
})

describe('withGameHostCapacity', () => {
  const state = {
    role: 'lead',
    agents: [
      member('a'),
      member('b', { remote: onImac() }),
      member('c', { remote: onImac(true, true) })
    ],
    lead: { autostart: false, cap: 10, agent: 'claude' },
    hosts: [
      { host: 'local', cap: 4, status: 'ok' },
      { host: 'imac', id: 'env_imac', cap: 6, status: 'ok' }
    ],
    pausedMembers: [{ worktreeGone: false }]
  } as unknown as OrchestratorGameState
  const readings = [
    { host: 'local', reading: { kind: 'ok' as const, machine: local } },
    { host: 'imac', reading: { kind: 'ok' as const, machine: imac } }
  ]

  it('counts a lead’s members per host as game launch does: paused on local, gone nowhere', () => {
    expect(
      withGameHostCapacity(state, readings).hostCapacity?.map((one) => [
        one.host,
        one.running,
        one.cap
      ])
    ).toEqual([
      ['local', 2, 4],
      ['imac', 1, 6]
    ])
  })

  it('leaves a member, and a lead without per-host caps or readings, as they were', () => {
    const asMember = { ...state, role: 'member' as const }
    const unplaced = { ...state, hosts: undefined }
    expect(withGameHostCapacity(asMember, readings)).toBe(asMember)
    expect(withGameHostCapacity(state, null)).toBe(state)
    expect(withGameHostCapacity(unplaced, readings)).toBe(unplaced)
  })

  it('gives a lead with no saved host this machine alone, with its local members', () => {
    const alone = { ...state, hosts: undefined, agents: [member('a'), member('d')] }
    const next = withGameHostCapacity(alone, readings.slice(0, 1))
    expect(next.hostCapacity).toBeUndefined()
    expect(next.localHost).toEqual({ host: 'local', running: 3, cap: 10, status: 'ok', ...local })
    expect(
      withGameHostCapacity({ ...alone, role: 'member' }, readings.slice(0, 1))
    ).not.toHaveProperty('localHost')
  })

  it('counts other projects’ members on this machine in its running, and names them (ORCA-1284)', () => {
    const alone = {
      ...state,
      hosts: undefined,
      agents: [member('a')],
      otherProjectMembers: [{ host: 'local', repo: 'cineco', running: 2 }]
    }
    expect(withGameHostCapacity(alone, readings.slice(0, 1)).localHost).toEqual({
      host: 'local',
      running: 4,
      cap: 10,
      others: [{ repo: 'cineco', running: 2 }],
      status: 'ok',
      ...local
    })
  })
})

describe('formatGameHostCapacity', () => {
  it('prints one line per host with its cap, cores, free memory and load', () => {
    expect(
      formatGameHostCapacity([
        { host: 'local', running: 3, cap: 4, status: 'ok', ...local },
        { host: 'imac', running: 2, status: 'ok', ...imac },
        { host: 'm1', running: 0, cap: 6, status: 'unreachable' }
      ])
    ).toEqual([
      'Hosts:',
      '  local  3/4 running · 10 cores · 9.0 of 16 GB free · load 2.1',
      '  imac   2 running · 4 cores · 4.9 of 52 GB free · load 3.8 · low memory',
      '  m1     0/6 running · not answering'
    ])
  })

  it('splits a host’s running between this project and the others on it (ORCA-1284)', () => {
    expect(
      formatGameHostCapacity([
        {
          host: 'local',
          running: 5,
          cap: 5,
          others: [
            { repo: 'cineco', running: 2 },
            { repo: 'koombea', running: 1 }
          ],
          status: 'ok',
          ...local
        }
      ])
    ).toEqual([
      'Hosts:',
      '  local  5/5 running (this project 2, cineco 2, koombea 1) · 10 cores · 9.0 of 16 GB free · load 2.1'
    ])
  })

  it('flags a paired host this lead cannot launch on, and says nothing for a ready one', () => {
    const repo = { id: 'h', displayName: 'orca-oss', path: '/w', remoteKey: null }
    expect(
      formatGameHostCapacity([
        { host: 'm1', running: 0, status: 'ok', ...imac, launch: { kind: 'ready', repo } },
        { host: 'k', running: 0, status: 'ok', ...local, launch: { kind: 'refused', reason: 'x' } }
      ]).slice(1)
    ).toEqual([
      '  m1  0 running · 4 cores · 4.9 of 52 GB free · load 3.8 · low memory',
      '  k   0 running · 10 cores · 9.0 of 16 GB free · load 2.1 · refused by repo scope'
    ])
  })

  it('prints CPU use next to the load, and calls busy by CPU rather than an I/O load', () => {
    const io = { ...local, loadAverage1m: 13.9, cpuUsagePercent: 22 }
    const hot = { ...local, loadAverage1m: 4, cpuUsagePercent: 96 }
    expect(
      formatGameHostCapacity([
        { host: 'm1', running: 2, status: 'ok', ...io },
        { host: 'k', running: 3, status: 'ok', ...hot }
      ]).slice(1)
    ).toEqual([
      '  m1  2 running · 10 cores · 9.0 of 16 GB free · load 13.9 · cpu 22%',
      '  k   3 running · 10 cores · 9.0 of 16 GB free · load 4.0 · cpu 96% · busy'
    ])
  })

  it('says a host without a CPU reading is busy at a load over its cores, and leaves out a load it lacks', () => {
    expect(
      formatGameHostCapacity([
        { host: 'win', running: 1, status: 'ok', ...local, loadAverage1m: null },
        {
          host: 'mini',
          running: 4,
          status: 'ok',
          ...imac,
          availableMemory: 20 * GB,
          loadAverage1m: 6
        }
      ]).slice(1)
    ).toEqual([
      '  win   1 running · 10 cores · 9.0 of 16 GB free',
      '  mini  4 running · 4 cores · 20 of 52 GB free · load 6.0 · busy'
    ])
  })
})

describe('free disk per host (ORCA-910)', () => {
  const disk = (free: number, total = 460) => ({
    workspaceDiskFree: free * GB,
    workspaceDiskTotal: total * GB
  })

  it('prints each host’s workspaces disk after its memory, flagged under 10 GB or a tenth', () => {
    expect(
      formatGameHostCapacity([
        { host: 'local', running: 1, status: 'ok', ...local, ...disk(120) },
        { host: 'imac', running: 2, status: 'ok', ...local, ...disk(4.9) },
        { host: 'big', running: 0, status: 'ok', ...local, ...disk(150, 2000) },
        { host: 'edge', running: 0, status: 'ok', ...local, ...disk(10, 90) }
      ]).slice(1)
    ).toEqual([
      '  local  1 running · 10 cores · 9.0 of 16 GB free · 120 of 460 GB disk free · load 2.1',
      '  imac   2 running · 10 cores · 9.0 of 16 GB free · 4.9 of 460 GB disk free · load 2.1 · low disk',
      '  big    0 running · 10 cores · 9.0 of 16 GB free · 150 of 2000 GB disk free · load 2.1 · low disk',
      '  edge   0 running · 10 cores · 9.0 of 16 GB free · 10 of 90 GB disk free · load 2.1'
    ])
  })

  it('shows no disk figure or flag for an older host that does not publish one', () => {
    expect(
      formatGameHostCapacity([{ host: 'old', running: 0, status: 'ok', ...local }]).slice(1)
    ).toEqual(['  old  0 running · 10 cores · 9.0 of 16 GB free · load 2.1'])
  })

  it('warns at launch on a host short of disk, and says nothing for one with room, no figure or no answer', () => {
    const row = (host: string, free?: number) =>
      ({
        host,
        running: 0,
        status: 'ok',
        ...local,
        ...(free === undefined ? {} : disk(free))
      }) as const
    const capacity = [
      row('imac', 4.9),
      row('m1', 200),
      row('old'),
      { host: 'gone', running: 0, status: 'unreachable' } as const
    ]
    expect(gameHostLowDiskWarningOf(capacity, 'imac', 'ORCA-1')).toBe(
      'imac is low on disk (4.9 of 460 GB disk free on its workspaces volume): ORCA-1 starts anyway, but its worktree and installs may fill it.'
    )
    for (const host of ['m1', 'old', 'gone', 'missing']) {
      expect(gameHostLowDiskWarningOf(capacity, host, 'ORCA-1')).toBeNull()
    }
  })
})

describe('gameHostBusyRefusalOf (ORCA-1284)', () => {
  const row = (host: string, machine: GameHostMachine) =>
    ({ host, running: 0, status: 'ok', ...machine }) as const

  it('refuses on this lead’s machine at three quarters of its cores, keeping room for its leads', () => {
    const busy = row('local', { ...local, loadAverage1m: 7.5 })
    expect(gameHostBusyRefusalOf([busy], 'local', 'ORCA-1')).toBe(
      'local is busy (load 7.5 on 10 cores, 9.0 of 16 GB free; this lead’s machine keeps a quarter of its cores for its leads): launch ORCA-1 later, on another host, or with --past-busy "<why>".'
    )
    expect(
      gameHostBusyRefusalOf([row('local', { ...local, loadAverage1m: 7.4 })], 'local', 'ORCA-1')
    ).toBeNull()
  })

  it('refuses on a paired host at its cores, or low on memory, naming the reading', () => {
    expect(
      gameHostBusyRefusalOf([row('m1', { ...local, loadAverage1m: 10 })], 'm1', 'ORCA-1')
    ).toBe(
      'm1 is busy (load 10.0 on 10 cores, 9.0 of 16 GB free): launch ORCA-1 later, on another host, or with --past-busy "<why>".'
    )
    expect(
      gameHostBusyRefusalOf([row('m1', { ...local, loadAverage1m: 9.9 })], 'm1', 'ORCA-1')
    ).toBeNull()
    expect(gameHostBusyRefusalOf([row('imac', imac)], 'imac', 'ORCA-1')).toBe(
      'imac is low on memory (load 3.8 on 4 cores, 4.9 of 52 GB free): launch ORCA-1 later, on another host, or with --past-busy "<why>".'
    )
  })

  // Why (ORCA-1537): Spotlight and mediaanalysisd I/O held m1 at load 13.9 on 10 cores with CPU at 22%.
  it('decides busy by CPU use when the host sends it, so an I/O load alone never refuses', () => {
    const io = { ...local, loadAverage1m: 13.9, cpuUsagePercent: 22 }
    const refusal = (host: string, machine: GameHostMachine) =>
      gameHostBusyRefusalOf([row(host, machine)], host, 'ORCA-1')
    const later = ': launch ORCA-1 later, on another host, or with --past-busy "<why>".'
    expect(refusal('m1', io)).toBeNull()
    expect(refusal('local', io)).toBeNull()
    expect(refusal('m1', { ...io, cpuUsagePercent: 90 })).toBe(
      `m1 is busy (cpu 90%, load 13.9 on 10 cores, 9.0 of 16 GB free)${later}`
    )
    expect(refusal('m1', { ...local, cpuUsagePercent: 89 })).toBeNull()
    expect(refusal('local', { ...local, cpuUsagePercent: 75 })).toBe(
      `local is busy (cpu 75%, load 2.1 on 10 cores, 9.0 of 16 GB free; this lead’s machine keeps a quarter of its cores for its leads)${later}`
    )
    expect(refusal('local', { ...local, cpuUsagePercent: 74 })).toBeNull()
    expect(refusal('m1', { ...io, availableMemory: 1 * GB })).toBe(
      `m1 is low on memory (cpu 22%, load 13.9 on 10 cores, 1.0 of 16 GB free)${later}`
    )
  })

  it('leaves a host it has no reading for, or one not answering, to the launch itself', () => {
    expect(gameHostBusyRefusalOf([], 'local', 'ORCA-1')).toBeNull()
    expect(
      gameHostBusyRefusalOf([{ host: 'm1', running: 0, status: 'unreachable' }], 'm1', 'ORCA-1')
    ).toBeNull()
    expect(
      gameHostBusyRefusalOf([row('local', { ...local, loadAverage1m: null })], 'local', 'ORCA-1')
    ).toBeNull()
  })
})
