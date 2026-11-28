import { describe, expect, it } from 'vitest'
import {
  gameDropTargetOf,
  parseGameDroppedAgents,
  serializeGameDroppedAgents,
  splitDroppedGameAgents,
  withDroppedGameAgent,
  withoutDroppedGameAgent
} from './orchestrator-game-dropped-agents'
import type { GameAgent } from './orchestrator-game-state'
import {
  parseGameForgottenAgents,
  withForgottenGameAgent,
  withoutForgottenGameAgents
} from './orchestrator-game-forgotten-agents'

const agent = (over: Partial<GameAgent>): GameAgent => ({
  paneKey: 'tab:leaf',
  displayName: 'orca-907',
  agentType: 'claude',
  state: 'idle',
  toolName: null,
  isLeader: false,
  ...over
})

const local = agent({ worktree: { id: 'repo1::/wt/907', branch: 'b', displayName: 'orca-907' } })
const remote = agent({
  paneKey: 'remote-found:env_m1:tab:leaf',
  remote: { host: 'm1', environmentId: 'env_m1', stateKnown: true },
  worktree: { id: 'wt-915', branch: 'b', displayName: 'orca-915' }
})
const AT = '2026-11-02T10:00:00.000Z'

// Why: a dropped agent stays out of the lead's fleet across refreshes and restarts (ORCA-943).
describe('dropped game agents', () => {
  it('hides a dropped agent by host and session, never the lead', () => {
    const dropped = withDroppedGameAgent(
      withDroppedGameAgent([], { ...gameDropTargetOf(remote)!, name: 'ORCA-915', at: AT }),
      { ...gameDropTargetOf(local)!, name: 'ORCA-907', at: AT }
    )
    const lead = agent({ isLeader: true, worktree: local.worktree })
    const other = agent({
      paneKey: 'tab:other',
      worktree: { id: 'wt-915', branch: 'b', displayName: 'x' }
    })

    expect(splitDroppedGameAgents([lead, local, remote, other], dropped)).toEqual({
      agents: [lead, other],
      dropped: [local, remote]
    })
  })

  it('keeps one entry per agent, and restoring removes it', () => {
    const once = withDroppedGameAgent([], { ...gameDropTargetOf(local)!, name: 'ORCA-907', at: AT })
    const twice = withDroppedGameAgent(once, {
      ...gameDropTargetOf(local)!,
      name: 'ORCA-907',
      at: AT
    })

    expect(twice).toEqual([
      {
        worktreeId: 'repo1::/wt/907',
        environmentId: null,
        sessions: ['tab:leaf'],
        name: 'ORCA-907',
        droppedAt: AT
      }
    ])
    expect(withoutDroppedGameAgent(twice, gameDropTargetOf(local)!)).toEqual([])
  })

  it('reads back what it wrote and skips entries it cannot read', () => {
    const list = withDroppedGameAgent([], {
      ...gameDropTargetOf(remote)!,
      name: 'ORCA-915',
      at: AT
    })
    const text = serializeGameDroppedAgents(list)

    expect(parseGameDroppedAgents(text)).toEqual(list)
    expect(
      parseGameDroppedAgents(JSON.stringify({ version: 1, dropped: [{ worktreeId: 4 }, ...list] }))
    ).toEqual(list)
    expect(parseGameDroppedAgents('not json')).toEqual([])
  })
})

describe('forgotten game agents (ORCA-1476)', () => {
  it('hides only the removed pane, never a sibling in its worktree or the lead', () => {
    const sibling = agent({ paneKey: 'tab:other', worktree: local.worktree })
    const lead = agent({ paneKey: 'tab:leaf', isLeader: true })
    const forgotten = withForgottenGameAgent([], {
      paneKey: 'tab:leaf',
      name: 'x',
      forgottenAt: AT
    })

    expect(withoutForgottenGameAgents([lead, local, sibling], forgotten)).toEqual([lead, sibling])
  })

  it('reads entries beside the drops, and an older file without them forgets nothing', () => {
    const forgotten = [{ paneKey: 'remote:ctx_1', name: 'orca-1', forgottenAt: AT }]
    const text = serializeGameDroppedAgents([], forgotten)

    expect(parseGameForgottenAgents(text)).toEqual(forgotten)
    expect(parseGameDroppedAgents(text)).toEqual([])
    expect(parseGameForgottenAgents(serializeGameDroppedAgents([]))).toEqual([])
  })
})

// Why by session: a drop kept by worktree hid every session there and a new one at its path (ORCA-1485).
describe('dropped game sessions (ORCA-1485)', () => {
  it('hides only the dropped session, not a sibling in its worktree or folder', () => {
    const sibling = agent({ paneKey: 'tab:sibling', worktree: local.worktree })
    const inLeadFolder = agent({ paneKey: 'tab:member', isMember: true })
    const dropped = withDroppedGameAgent([], {
      ...gameDropTargetOf(inLeadFolder, 'repo1::/folder')!,
      name: 'member',
      at: AT
    })

    expect(gameDropTargetOf(inLeadFolder, 'repo1::/folder')).toEqual({
      worktreeId: 'repo1::/folder',
      environmentId: null,
      sessions: ['tab:member']
    })
    expect(splitDroppedGameAgents([local, sibling, inLeadFolder], dropped)).toEqual({
      agents: [local, sibling],
      dropped: [inLeadFolder]
    })
  })

  it("hides a detached remote member's found row by its leaf, whatever its tab key reads", () => {
    const leaf = '5f0c2a8e-1b3d-4c5e-8f9a-0b1c2d3e4f5a'
    const found = { ...remote, paneKey: `remote-found:env_m1:tab-host:${leaf}` }
    const dropped = withDroppedGameAgent([], {
      worktreeId: 'wt-915',
      environmentId: 'env_m1',
      sessions: ['remote:ctx_915', `remote-found:env_m1:other-tab-form:${leaf}`],
      name: 'ORCA-915',
      at: AT
    })

    expect(splitDroppedGameAgents([found], dropped).dropped).toEqual([found])
    expect(
      splitDroppedGameAgents([{ ...found, paneKey: 'remote-found:env_m1:t:x' }], dropped)
    ).toMatchObject({ dropped: [] })
    expect(withoutDroppedGameAgent(dropped, gameDropTargetOf(found)!)).toEqual([])
  })

  it("still reads an older Orca's entry, which hides by worktree, and a new drop there replaces it", () => {
    const sibling = agent({ paneKey: 'tab:sibling', worktree: local.worktree })
    const older = [{ worktreeId: 'repo1::/wt/907', environmentId: null, name: 'x', droppedAt: AT }]

    expect(parseGameDroppedAgents(serializeGameDroppedAgents(older))).toEqual(older)
    expect(splitDroppedGameAgents([local, sibling], older).dropped).toEqual([local, sibling])
    const replaced = withDroppedGameAgent(older, {
      ...gameDropTargetOf(local)!,
      name: 'x',
      at: AT
    })
    expect(splitDroppedGameAgents([local, sibling], replaced).dropped).toEqual([local])
  })
})
