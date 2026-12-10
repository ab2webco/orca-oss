import { describe, expect, it } from 'vitest'
import {
  agentHomeFacts,
  agentRightSidebarItemOrder,
  teamSidebarAgentOf
} from './team-sidebar-agent-view'

const member = { kind: 'member', paneKey: 'tab-1:leaf-1', worktreeId: 'wt-1' } as const
const lead = { kind: 'lead', paneKey: 'tab-0:leaf-0', worktreeId: null } as const

describe('teamSidebarAgentOf', () => {
  it('is the selected lead or member while the workspace it opened is still the active one', () => {
    expect(teamSidebarAgentOf(member, 'wt-1', 'wt-1')).toEqual(member)
    expect(teamSidebarAgentOf(lead, 'wt-main', 'wt-main')).toEqual(lead)
  })

  it('lets go once the person opens another workspace, so the strip returns to normal', () => {
    expect(teamSidebarAgentOf(member, 'wt-1', 'wt-2')).toBeNull()
    expect(teamSidebarAgentOf(lead, 'wt-main', null)).toBeNull()
  })

  it('is nothing for a project or no selection', () => {
    expect(
      teamSidebarAgentOf({ kind: 'project', repoId: 'r', worktreeId: 'wt-1' }, 'wt-1', 'wt-1')
    ).toBeNull()
    expect(teamSidebarAgentOf(null, 'wt-1', 'wt-1')).toBeNull()
  })
})

describe('agentRightSidebarItemOrder', () => {
  it("puts the agent's own tabs first, as upstream's bot view does, then the other built-ins, then plugins", () => {
    expect(
      agentRightSidebarItemOrder([
        'explorer',
        'vault',
        'source-control',
        'checks',
        'team',
        'plugin:acme/panel'
      ])
    ).toEqual([
      'agent',
      'agent-connectors',
      'vault',
      'explorer',
      'team',
      'source-control',
      'checks',
      'plugin:acme/panel'
    ])
  })
})

describe('agentHomeFacts', () => {
  const fact = (key: string) => ({ key, label: key, value: key })

  it('leaves out what the header already says and the steward log, keeping the rest in order', () => {
    const facts = [
      'status',
      'action',
      'waitingOn',
      'question',
      'host',
      'model',
      'effort',
      'branch',
      'steward'
    ].map(fact)
    expect(agentHomeFacts(facts).map((one) => one.key)).toEqual([
      'action',
      'waitingOn',
      'question',
      'model',
      'effort',
      'branch'
    ])
  })
})
