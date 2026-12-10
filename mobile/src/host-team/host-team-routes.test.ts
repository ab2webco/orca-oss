import { describe, expect, it } from 'vitest'
import type { HostLeadEntry } from './host-team-model'
import { hostLeadSessionPath } from './host-team-routes'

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
})
