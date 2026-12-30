import { describe, expect, it, vi } from 'vitest'
import type { TeamMemberCard } from '../../../../shared/team-panel-model-types'
import { teamLocalHostLabel } from '@/lib/team-local-host-label'
import { teamSceneWhoOf } from './team-scene-who'

vi.mock('../team-panel/team-session-open', () => ({ openTeamSession: vi.fn() }))

const card = (host: TeamMemberCard['host']): TeamMemberCard =>
  ({ paneKey: 'p-m', name: 'Smith', host, condition: 'working', ticket: null }) as TeamMemberCard

// ORCA-1833 (review C2): a paired host publishes its own machine as local, as Home names it.
describe("a scene member's label", () => {
  it("names a local member's machine after the read's host, else this machine", () => {
    const detail = (name?: string) =>
      teamSceneWhoOf([card({ kind: 'local' })], name).get('p-m')?.detail ?? ''
    expect(detail('m1 box')).toContain('m1 box')
    expect(detail()).toContain(teamLocalHostLabel())
  })

  it("keeps a third machine's own name", () => {
    const m2 = { kind: 'remote' as const, name: 'm2', environmentId: 'env-m2', reachable: true }
    expect(teamSceneWhoOf([card(m2)], 'm1 box').get('p-m')?.detail).toContain('m2')
  })
})
