import { describe, expect, it } from 'vitest'
import {
  AgentSessionTabInventory,
  type AgentSessionTabPersistence,
  type AgentSessionTabRecord
} from './agent-session-tab-inventory'
import { structuredAgentSessionHostTabId } from '../../shared/agent-session/view/structured-agent-session-host-tab-id'

function chat(sessionId: string, worktreeId = 'r1::/wt'): AgentSessionTabRecord {
  return {
    tabId: `tab-${sessionId}`,
    sessionId,
    worktreeId,
    worktreePath: '/wt',
    repoId: 'r1',
    agent: 'claude',
    title: 'Claude Chat',
    createdAt: 1
  }
}

function disk(
  initial: string | null = null
): AgentSessionTabPersistence & { contents: string | null } {
  const file = {
    contents: initial,
    read: () => file.contents,
    write: (next: string) => {
      file.contents = next
    }
  }
  return file
}

describe('AgentSessionTabInventory', () => {
  it("lists a chat saved under the old chat-<id> default by the id the window's close is keyed by", () => {
    const inventory = new AgentSessionTabInventory()
    inventory.add({ ...chat('s1'), tabId: 'chat-s1' })
    inventory.add({ ...chat('s2'), tabId: structuredAgentSessionHostTabId('s2') })
    expect(inventory.snapshot('r1::/wt').tabs.map((tab) => tab.id)).toEqual([
      'agent-session:s1',
      'agent-session:s2'
    ])
  })

  it("publishes a worktree's chats as upstream agent-session tabs, a newer version per change", () => {
    const inventory = new AgentSessionTabInventory()
    inventory.add(chat('s1'))
    const first = inventory.snapshot('r1::/wt')
    inventory.add(chat('s2'))
    inventory.add(chat('s3', 'r2::/other'))
    const second = inventory.snapshot('r1::/wt')

    expect(first.tabs).toEqual([
      {
        type: 'agent-session',
        id: 'tab-s1',
        title: 'Claude Chat',
        sessionId: 's1',
        agent: 'claude',
        appendToGroup: true,
        isActive: false
      }
    ])
    expect(second.tabs.map((tab) => tab.id)).toEqual(['tab-s1', 'tab-s2'])
    expect(second.snapshotVersion).toBeGreaterThan(first.snapshotVersion)
    expect(second.publicationEpoch).toBe(first.publicationEpoch)
  })

  it('keeps publishing a worktree whose last chat closed, as an empty list', () => {
    const inventory = new AgentSessionTabInventory()
    inventory.add(chat('s1'))
    expect(inventory.remove('s1')).toBe(true)
    expect(inventory.remove('s1')).toBe(false)

    expect(inventory.snapshots()).toEqual([
      expect.objectContaining({ worktree: 'r1::/wt', tabs: [], snapshotVersion: 2 })
    ])
  })

  it('tells listeners which worktree changed, and only on a real change', () => {
    const inventory = new AgentSessionTabInventory()
    const changed: string[] = []
    inventory.onChanged((worktreeId) => changed.push(worktreeId))
    inventory.add(chat('s1'))
    inventory.add(chat('s1'))
    inventory.update('s1', { providerSessionId: 'claude-1' })
    inventory.update('s1', { providerSessionId: 'claude-1' })

    expect(changed).toEqual(['r1::/wt', 'r1::/wt'])
  })

  it('saves every change and lists what an earlier run saved under a new epoch', () => {
    const file = disk()
    const before = new AgentSessionTabInventory()
    before.attachPersistence(file)
    before.add(chat('s1'))
    before.update('s1', { providerSessionId: 'claude-1' })

    const after = new AgentSessionTabInventory()
    after.attachPersistence(file)

    expect(after.record('s1')).toEqual({ ...chat('s1'), providerSessionId: 'claude-1' })
    expect(after.snapshot('r1::/wt').tabs).toEqual([expect.objectContaining({ sessionId: 's1' })])
    expect(after.snapshot('r1::/wt').publicationEpoch).not.toBe(
      before.snapshot('r1::/wt').publicationEpoch
    )
  })

  it('starts empty from a damaged or foreign file instead of failing', () => {
    const damaged = new AgentSessionTabInventory()
    damaged.attachPersistence(disk('{not json'))
    const foreign = new AgentSessionTabInventory()
    foreign.attachPersistence(disk(JSON.stringify([{ sessionId: 's1' }, chat('s2')])))

    expect(damaged.saved()).toEqual([])
    expect(foreign.saved().map((record) => record.sessionId)).toEqual(['s2'])
  })

  it("opens a tab saved under the old 'Claude' default as upstream's 'Claude Chat', keeping a name a person chose", () => {
    const inventory = new AgentSessionTabInventory()
    inventory.attachPersistence(
      disk(
        JSON.stringify([
          { ...chat('s1'), title: 'Claude' },
          { ...chat('s2'), title: 'Claude', titleSource: 'user' },
          { ...chat('s3'), title: 'Fix the login bug' }
        ])
      )
    )

    expect(inventory.saved().map((record) => record.title)).toEqual([
      'Claude Chat',
      'Claude',
      'Fix the login bug'
    ])
  })
})
