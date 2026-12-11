import { describe, expect, it } from 'vitest'
import type { HostLeadEntry } from './host-team-model'
import { hostLeadSessionPath, hostMemberTerminalPath } from './host-team-routes'

const entry = (project: string | null) =>
  ({
    caller: { worktreeId: 'repo-1::/Users/dev/web', terminalHandle: 'term 1', paneKey: 'tab-1:a' },
    project
  }) as HostLeadEntry

describe('hostLeadSessionPath', () => {
  it('opens the lead terminal tab with its Team sheet open', () => {
    expect(hostLeadSessionPath('h1', entry('web'))).toBe(
      '/h/h1/session/repo-1%3A%3A%2FUsers%2Fdev%2Fweb?name=web&terminal=term%201&team=open'
    )
  })

  it('leaves the name out when the host gave no project', () => {
    expect(hostLeadSessionPath('h1', entry(null))).toBe(
      '/h/h1/session/repo-1%3A%3A%2FUsers%2Fdev%2Fweb?terminal=term%201&team=open'
    )
  })

  it("opens the lead's + sheet instead for Add member", () => {
    expect(hostLeadSessionPath('h1', entry(null), 'add')).toBe(
      '/h/h1/session/repo-1%3A%3A%2FUsers%2Fdev%2Fweb?terminal=term%201&team=add'
    )
  })
})

describe('hostMemberTerminalPath', () => {
  it("opens the member's own tab, by handle when the host sent one", () => {
    expect(
      hostMemberTerminalPath('h1', { worktreeId: 'w::/a', tabId: 'tab-9', terminal: 'term 9' })
    ).toBe('/h/h1/session/w%3A%3A%2Fa?terminal=term%209&tab=tab-9')
    expect(
      hostMemberTerminalPath('h1', { worktreeId: 'w::/a', tabId: 'tab-9', terminal: null })
    ).toBe('/h/h1/session/w%3A%3A%2Fa?tab=tab-9')
  })
})
