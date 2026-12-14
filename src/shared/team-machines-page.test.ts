import { describe, expect, it } from 'vitest'
import type { TeamHost, TeamMachine } from './team-panel-model-types'
import { teamMachineKeyOf, teamMachinePageCardsOf, teamPlatformText } from './team-machines-page'

const machine = (host: TeamHost, over: Partial<TeamMachine> = {}): TeamMachine => ({
  host,
  running: 0,
  cap: null,
  status: 'idle',
  reading: { kind: 'unread' },
  launch: { kind: 'unknown' },
  ...over
})
const imac: TeamHost = { kind: 'remote', name: 'imac', environmentId: 'env-imac', reachable: true }
const m1: TeamHost = { kind: 'remote', name: 'm1', environmentId: 'env-m1', reachable: false }
const member = (paneKey: string, host: TeamHost) => ({ paneKey, name: paneKey, host })

describe('teamMachinePageCardsOf', () => {
  it('puts this machine first, then each paired host in the order the team reports them', () => {
    const cards = teamMachinePageCardsOf({
      machines: [machine(m1), machine({ kind: 'local' }), machine(imac)],
      members: [],
      platformOf: () => null
    })

    expect(cards.map((card) => card.key)).toEqual(['local', 'remote:env-m1', 'remote:env-imac'])
  })

  it("lists on each card the members running there, and none of another host's", () => {
    const cards = teamMachinePageCardsOf({
      machines: [machine({ kind: 'local' }), machine(imac)],
      members: [member('a', imac), member('b', { kind: 'local' }), member('c', imac)],
      platformOf: () => null
    })

    expect(cards.map((card) => card.members.map((one) => one.paneKey))).toEqual([['b'], ['a', 'c']])
  })

  it("names each machine's system only when its host reported one", () => {
    const cards = teamMachinePageCardsOf({
      machines: [machine({ kind: 'local' }), machine(imac), machine(m1)],
      members: [],
      platformOf: (host) =>
        host.kind === 'local' ? 'darwin' : host.environmentId === 'env-imac' ? 'linux' : null
    })

    expect(cards.map((card) => card.platform)).toEqual(['macOS', 'Linux', null])
  })
})

describe('teamMachineKeyOf', () => {
  it('keys a remote host by its environment, else its name, as the left host headings do', () => {
    expect(teamMachineKeyOf({ kind: 'local' })).toBe('local')
    expect(teamMachineKeyOf(imac)).toBe('remote:env-imac')
    expect(
      teamMachineKeyOf({ kind: 'remote', name: 'box', environmentId: null, reachable: true })
    ).toBe('remote:box')
  })
})

describe('teamPlatformText', () => {
  it('reads the three desktop systems and leaves any other unnamed', () => {
    expect(teamPlatformText('darwin')).toBe('macOS')
    expect(teamPlatformText('linux')).toBe('Linux')
    expect(teamPlatformText('win32')).toBe('Windows')
    expect(teamPlatformText('freebsd')).toBeNull()
    expect(teamPlatformText(null)).toBeNull()
  })
})
