import { describe, expect, it } from 'vitest'
import { getDefaultSettings } from '../../../../shared/constants'
import { createTestStore, makeWorktree, seedStore } from './store-test-helpers'

const WORKTREE_ID = 'repo1::/path/wt1'
const PROVIDER_SESSION = { key: 'session_id' as const, id: 'session-a' }

function seeded() {
  const store = createTestStore()
  seedStore(store, {
    settings: getDefaultSettings('/tmp'),
    worktreesByRepo: {
      repo1: [makeWorktree({ id: WORKTREE_ID, repoId: 'repo1', path: '/path/wt1' })]
    }
  })
  return store
}

describe('createTab agent launch fields', () => {
  it("records the host launch's pane on the tab", () => {
    const store = seeded()
    const tab = store.getState().createTab(WORKTREE_ID, undefined, undefined, {
      launchAgent: 'claude',
      agentLaunchPane: { leafId: 'leaf-1' }
    })
    expect(
      store.getState().tabsByWorktree[WORKTREE_ID]?.find((t) => t.id === tab.id)
    ).toMatchObject({ agentLaunchPane: { leafId: 'leaf-1' } })
  })

  it('publishes the resume claim in the same update as the pending startup', () => {
    const store = seeded()
    const states: ReturnType<typeof store.getState>[] = []
    const unsubscribe = store.subscribe((state) => states.push(state))
    const claim = {
      worktreeId: WORKTREE_ID,
      launchAgent: 'claude' as const,
      providerSession: PROVIDER_SESSION
    }

    const tab = store.getState().createTab(WORKTREE_ID, undefined, undefined, {
      launchAgent: 'claude',
      pendingStartup: { command: 'claude --resume session-a', resumeOrigin: 'saved' },
      automaticResumeClaim: claim
    })
    unsubscribe()

    const published = states.find((state) => state.pendingStartupByTabId[tab.id] !== undefined)
    expect(published?.automaticAgentResumeClaimsByTabId[tab.id]).toEqual(claim)
  })

  it('claims nothing for a tab created without a claim', () => {
    const store = seeded()
    const tab = store.getState().createTab(WORKTREE_ID)
    expect(store.getState().automaticAgentResumeClaimsByTabId[tab.id]).toBeUndefined()
  })
})
