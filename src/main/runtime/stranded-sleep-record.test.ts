import { describe, expect, it } from 'vitest'
import type { SleepingAgentSessionRecord } from '../../shared/agent-session-resume'
import type { WorkspaceSessionState } from '../../shared/workspace-session-state-types'
import { dropStrandedSleepRecord } from './stranded-sleep-record'

const record = (extra: Partial<SleepingAgentSessionRecord> = {}): SleepingAgentSessionRecord =>
  ({
    paneKey: 'tab-1:leaf-1',
    tabId: 'tab-1',
    worktreeId: 'r1::/wt',
    agent: 'claude',
    providerSession: { key: 'session_id', id: 'abc' },
    prompt: 'fix it',
    state: 'working',
    capturedAt: 1,
    updatedAt: 1,
    origin: 'worktree-sleep',
    ...extra
  }) as SleepingAgentSessionRecord

const session = (
  sleeping: SleepingAgentSessionRecord,
  tabIds: string[] = []
): WorkspaceSessionState =>
  ({
    tabsByWorktree: { 'r1::/wt': tabIds.map((id) => ({ id })) },
    sleepingAgentSessionsByPaneKey: {
      [sleeping.paneKey]: sleeping,
      'tab-9:leaf-9': record({ paneKey: 'tab-9:leaf-9' })
    }
  }) as unknown as WorkspaceSessionState

describe('dropStrandedSleepRecord', () => {
  it('drops a workspace-sleep record whose tab is gone, and keeps the others', () => {
    const next = dropStrandedSleepRecord(session(record()), 'r1::/wt', 'tab-1:leaf-1')

    expect(Object.keys(next?.sleepingAgentSessionsByPaneKey ?? {})).toEqual(['tab-9:leaf-9'])
  })

  it('keeps a record whose tab is still listed, another worktree’s, or one only a quit captured', () => {
    expect(
      dropStrandedSleepRecord(session(record(), ['tab-1']), 'r1::/wt', 'tab-1:leaf-1')
    ).toBeNull()
    expect(dropStrandedSleepRecord(session(record()), 'r2::/other', 'tab-1:leaf-1')).toBeNull()
    expect(
      dropStrandedSleepRecord(session(record({ origin: 'quit' })), 'r1::/wt', 'tab-1:leaf-1')
    ).toBeNull()
    expect(
      dropStrandedSleepRecord(session(record({ state: 'done' })), 'r1::/wt', 'tab-1:leaf-1')
    ).toBeNull()
    expect(
      dropStrandedSleepRecord(
        session(record({ state: 'done', restoreOnTabOpenOnly: true })),
        'r1::/wt',
        'tab-1:leaf-1'
      )
    ).not.toBeNull()
  })
})
