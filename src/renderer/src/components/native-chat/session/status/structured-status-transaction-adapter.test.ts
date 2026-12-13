import { beforeEach, expect, it } from 'vitest'
import { useAppStore } from '@/store'
import { toUpstreamStatusTransaction } from './structured-status-transaction-adapter'

const paneKey = 'chat:adapter-session'
const at = Date.UTC(2026, 0, 15, 12, 0, 0)

beforeEach(() => {
  useAppStore.getState().removeAgentStatus(paneKey)
})

function writeWorking(updatedAt: number, allowOlderTimestamp?: boolean): boolean {
  return useAppStore.getState().transactAgentStatuses((own) =>
    toUpstreamStatusTransaction(own).apply({
      paneKey,
      payload: {
        state: 'working',
        prompt: 'hi',
        agentType: 'claude',
        workingMode: 'monitoring',
        mainAgent: { state: 'working', stateStartedAt: updatedAt }
      },
      timing: { updatedAt, stateStartedAt: updatedAt, allowOlderTimestamp },
      routing: { tabId: 'chat-tab', worktreeId: 'wt-1' },
      metadata: { structuredHostOwned: true, terminalResumeEligible: false }
    })
  )
}

it('writes upstream’s structured fields onto our row', () => {
  expect(writeWorking(at)).toBe(true)
  const row = useAppStore.getState().agentStatusByPaneKey.get(paneKey)
  expect(row).toMatchObject({
    state: 'working',
    workingMode: 'monitoring',
    mainAgent: { state: 'working' },
    structuredHostOwned: true,
    terminalResumeEligible: false
  })
})

it('lets the ordered structured feed correct an older clock, and only when it says so', () => {
  writeWorking(at)
  writeWorking(at - 1_000)
  expect(useAppStore.getState().agentStatusByPaneKey.get(paneKey)?.updatedAt).toBe(at)
  writeWorking(at - 1_000, true)
  expect(useAppStore.getState().agentStatusByPaneKey.get(paneKey)?.updatedAt).toBe(at - 1_000)
})

it('keeps a program-status facet on the live row and clears it on null', () => {
  writeWorking(at)
  const facet = { state: 'working' as const, progress: 40, observedAt: at }
  const applied = useAppStore.getState().transactAgentStatuses((own) =>
    toUpstreamStatusTransaction(own).apply({
      kind: 'programStatus',
      paneKey,
      programStatus: facet
    })
  )
  expect(applied).toBe(true)
  expect(useAppStore.getState().agentStatusByPaneKey.get(paneKey)?.programStatus).toEqual(facet)
  useAppStore.getState().transactAgentStatuses((own) =>
    toUpstreamStatusTransaction(own).apply({
      kind: 'programStatus',
      paneKey,
      programStatus: null
    })
  )
  expect(useAppStore.getState().agentStatusByPaneKey.get(paneKey)?.programStatus).toBeUndefined()
})

it('ignores a program-status facet for a pane with no row', () => {
  const applied = useAppStore.getState().transactAgentStatuses((own) =>
    toUpstreamStatusTransaction(own).apply({
      kind: 'programStatus',
      paneKey,
      programStatus: { state: 'working', observedAt: at }
    })
  )
  expect(applied).toBe(false)
  expect(useAppStore.getState().agentStatusByPaneKey.has(paneKey)).toBe(false)
})
