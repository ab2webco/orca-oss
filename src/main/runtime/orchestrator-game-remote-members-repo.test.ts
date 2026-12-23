import { describe, expect, it } from 'vitest'
import {
  remoteGameMembersOf,
  type RemoteGameMemberSource
} from './orchestrator-game-remote-members'

const source: RemoteGameMemberSource = {
  dispatchId: 'ctx_1850',
  taskTitle: 'CIN-1850 cartelera',
  hostName: 'imac',
  environmentId: 'env_imac',
  remoteTerminalHandle: 'term_1850',
  remoteWorktreeId: 'repo::/home/me/cin-1850',
  stage: 'agent_started',
  lastActivityAt: '2026-12-23T14:00:00.000Z',
  createdAt: '2026-12-23 13:00:00',
  finished: false,
  ticketDone: false,
  earlierLead: false,
  launch: null
}

// Why null, not absent: game review reads a member's left branches in this repo, and absent means an older Orca that did not say (ORCA-1774 F2).
describe("a paired-host member's repo in the lead's state", () => {
  it("names the --repo a member was started in, and null for the lead's own repo", async () => {
    const shown = await remoteGameMembersOf(
      [
        { ...source, repo: 'name:cineco-frontend' },
        {
          ...source,
          dispatchId: 'ctx_1851',
          remoteWorktreeId: 'repo::/home/me/cin-1851',
          repo: null
        },
        { ...source, dispatchId: 'ctx_1852', remoteWorktreeId: 'repo::/home/me/cin-1852' }
      ],
      {
        showOf: async () => ({ branch: 'fix/cin-1850', title: null, liveness: 'running' }),
        reviewOf: async () => null
      }
    )

    expect(shown.map((member) => member.remote?.repo)).toEqual(['name:cineco-frontend', null, null])
  })
})
