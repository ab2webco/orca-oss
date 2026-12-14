import { describe, expect, it } from 'vitest'
import type { HostLeadEntry } from './host-team-model'
import { hostMemberGroupsOf } from './host-member-groups'

const member = (key: string, host: string | null) => ({ key, name: key, host })

const entry = (members: unknown[], machines: unknown[] = []) =>
  ({
    view: { members, work: { machines: { kind: 'ready', value: machines } } }
  }) as unknown as HostLeadEntry

const unreachable = (name: string, lastSeenAt: number | null) => ({
  host: { kind: 'remote', name, environmentId: null, reachable: false },
  reading: { kind: 'unreachable', lastSeenAt }
})

describe('hostMemberGroupsOf', () => {
  it("groups every lead's members by machine, this computer first, then the others by name", () => {
    const groups = hostMemberGroupsOf([
      entry([member('a', 'imac'), member('b', null)]),
      entry([member('c', 'build'), member('d', null)])
    ])

    expect(groups.map((one) => [one.host, one.members.map((m) => m.key)])).toEqual([
      [null, ['b', 'd']],
      ['build', ['c']],
      ['imac', ['a']]
    ])
  })

  it('marks a machine the lead cannot reach as offline, with when it last answered, and puts it last', () => {
    const groups = hostMemberGroupsOf([
      entry([member('a', 'build'), member('b', 'imac')], [unreachable('build', 1_000)])
    ])

    expect(groups.map((one) => [one.host, one.offline])).toEqual([
      ['imac', null],
      ['build', { lastSeenAt: 1_000 }]
    ])
  })

  it('has no group while no lead has members', () => {
    expect(hostMemberGroupsOf([entry([])])).toEqual([])
  })
})
