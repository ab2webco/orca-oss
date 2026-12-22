import { describe, expect, it } from 'vitest'
import { teamSidebarRepoHostResolver } from './team-sidebar-repo-host'

const KOOMBEA_ID = '46247b2e-331c-42a8-af2c-af8d81688974'
const environments = [
  { id: KOOMBEA_ID, name: 'koombea' },
  { id: 'env-imac', name: 'imac' },
  { id: 'env-a', name: 'twin' },
  { id: 'env-b', name: 'twin' }
]

describe('teamSidebarRepoHostResolver', () => {
  const resolve = teamSidebarRepoHostResolver(environments, true)

  it("counts a repo stamped with an environment's name as that environment's host", () => {
    expect(resolve('runtime:koombea')).toEqual({ hostId: `runtime:${KOOMBEA_ID}`, linked: true })
  })

  it('keeps a host stamped with its environment id, this computer and SSH hosts as they are', () => {
    expect(resolve(`runtime:${KOOMBEA_ID}`)).toEqual({
      hostId: `runtime:${KOOMBEA_ID}`,
      linked: true
    })
    expect(resolve('local')).toEqual({ hostId: 'local', linked: true })
    expect(resolve('ssh:box')).toEqual({ hostId: 'ssh:box', linked: true })
  })

  it('marks a paired host matching no environment, or a name two share, as not linked', () => {
    expect(resolve('runtime:gone')).toEqual({ hostId: 'runtime:gone', linked: false })
    expect(resolve('runtime:twin')).toEqual({ hostId: 'runtime:twin', linked: false })
  })

  it('marks nothing as not linked before the saved environments load', () => {
    expect(teamSidebarRepoHostResolver([], false)('runtime:gone')).toEqual({
      hostId: 'runtime:gone',
      linked: true
    })
  })
})
