import { describe, expect, it } from 'vitest'
import type { AgentStatusEntry } from '../../../shared/agent-status-types'
import type { AutomationRun } from '../../../shared/automations-types'
import { findReusableAutomationSession } from './automation-session-reuse'
import { agentStatusesFrom } from '../store/slices/agent-statuses-by-pane-key'

const leafId = '11111111-1111-4111-8111-111111111111'
const paneKey = `tab-1:${leafId}`
const splitLeafId = '22222222-2222-4222-8222-222222222222'
const splitPaneKey = `tab-1:${splitLeafId}`

function run(overrides: Partial<AutomationRun>): AutomationRun {
  return {
    id: 'run-1',
    automationId: 'auto-1',
    title: 'Run 1',
    scheduledFor: 1,
    status: 'completed',
    trigger: 'manual',
    workspaceId: 'wt-1',
    workspaceDisplayName: 'Workspace',
    sessionKind: 'terminal',
    chatSessionId: null,
    terminalSessionId: 'tab-1',
    terminalPaneKey: paneKey,
    terminalPtyId: 'pty-1',
    outputSnapshot: null,
    precheckResult: null,
    usage: null,
    error: null,
    startedAt: 1,
    dispatchedAt: 1,
    createdAt: 1,
    ...overrides
  }
}

function status(overrides: Partial<AgentStatusEntry> = {}): AgentStatusEntry {
  return {
    state: 'done',
    prompt: 'previous',
    updatedAt: 10,
    stateStartedAt: 10,
    paneKey,
    stateHistory: [],
    agentType: 'claude',
    ...overrides
  }
}

describe('automation session reuse', () => {
  it('selects the latest completed live session for the same automation and workspace', () => {
    const session = findReusableAutomationSession({
      automationId: 'auto-1',
      agentId: 'claude',
      worktreeId: 'wt-1',
      currentRunId: 'run-current',
      runs: [
        run({ id: 'run-old', terminalSessionId: 'tab-old', createdAt: 1 }),
        run({ id: 'run-new', terminalSessionId: 'tab-1', createdAt: 2 })
      ],
      state: {
        agentStatusByPaneKey: agentStatusesFrom({ [paneKey]: status() }),
        ptyIdsByTabId: { 'tab-1': ['pty-1'], 'tab-old': ['pty-old'] },
        terminalLayoutsByTabId: {
          'tab-1': { ptyIdsByLeafId: { [leafId]: 'pty-1' } },
          'tab-old': { ptyIdsByLeafId: {} }
        },
        unifiedTabsByWorktree: {
          'wt-1': [
            { contentType: 'terminal', entityId: 'tab-1' },
            { contentType: 'terminal', entityId: 'tab-old' }
          ]
        }
      } as never
    })

    expect(session).toEqual({ tabId: 'tab-1', ptyId: 'pty-1', paneKey })
  })

  it('uses the PTY recorded for the exact split-pane run', () => {
    const session = findReusableAutomationSession({
      automationId: 'auto-1',
      agentId: 'claude',
      worktreeId: 'wt-1',
      currentRunId: 'run-current',
      runs: [
        run({
          id: 'run-new',
          terminalSessionId: 'tab-1',
          terminalPaneKey: splitPaneKey,
          terminalPtyId: 'pty-right',
          createdAt: 2
        })
      ],
      state: {
        agentStatusByPaneKey: agentStatusesFrom({
          [splitPaneKey]: status({ paneKey: splitPaneKey })
        }),
        ptyIdsByTabId: { 'tab-1': ['pty-left', 'pty-right'] },
        terminalLayoutsByTabId: {
          'tab-1': {
            ptyIdsByLeafId: {
              [leafId]: 'pty-left',
              [splitLeafId]: 'pty-right'
            }
          }
        },
        unifiedTabsByWorktree: {
          'wt-1': [{ contentType: 'terminal', entityId: 'tab-1' }]
        }
      } as never
    })

    expect(session).toEqual({ tabId: 'tab-1', ptyId: 'pty-right', paneKey: splitPaneKey })
  })

  it('does not reuse legacy runs without exact pane and PTY identity', () => {
    const session = findReusableAutomationSession({
      automationId: 'auto-1',
      agentId: 'claude',
      worktreeId: 'wt-1',
      currentRunId: 'run-current',
      runs: [
        run({
          id: 'run-new',
          terminalSessionId: 'tab-1',
          terminalPaneKey: null,
          terminalPtyId: null,
          createdAt: 2
        })
      ],
      state: {
        agentStatusByPaneKey: agentStatusesFrom({ [paneKey]: status() }),
        ptyIdsByTabId: { 'tab-1': ['pty-1'] },
        terminalLayoutsByTabId: {
          'tab-1': { ptyIdsByLeafId: { [leafId]: 'pty-1' } }
        },
        unifiedTabsByWorktree: {
          'wt-1': [{ contentType: 'terminal', entityId: 'tab-1' }]
        }
      } as never
    })

    expect(session).toBeNull()
  })

  it('does not reuse an unrelated split pane for a run with exact pane identity', () => {
    const session = findReusableAutomationSession({
      automationId: 'auto-1',
      agentId: 'claude',
      worktreeId: 'wt-1',
      currentRunId: 'run-current',
      runs: [run({ id: 'run-new', terminalSessionId: 'tab-1', createdAt: 2 })],
      state: {
        agentStatusByPaneKey: agentStatusesFrom({
          [splitPaneKey]: status({ paneKey: splitPaneKey })
        }),
        ptyIdsByTabId: { 'tab-1': ['pty-1', 'pty-right'] },
        terminalLayoutsByTabId: {
          'tab-1': {
            ptyIdsByLeafId: {
              [leafId]: 'pty-1',
              [splitLeafId]: 'pty-right'
            }
          }
        },
        unifiedTabsByWorktree: {
          'wt-1': [{ contentType: 'terminal', entityId: 'tab-1' }]
        }
      } as never
    })

    expect(session).toBeNull()
  })

  it('rejects an exact run pane when its PTY is no longer live', () => {
    const session = findReusableAutomationSession({
      automationId: 'auto-1',
      agentId: 'claude',
      worktreeId: 'wt-1',
      currentRunId: 'run-current',
      runs: [run({ id: 'run-new', terminalSessionId: 'tab-1', createdAt: 2 })],
      state: {
        agentStatusByPaneKey: agentStatusesFrom({ [paneKey]: status() }),
        ptyIdsByTabId: { 'tab-1': ['pty-other'] },
        terminalLayoutsByTabId: { 'tab-1': { ptyIdsByLeafId: { [leafId]: 'pty-1' } } },
        unifiedTabsByWorktree: {
          'wt-1': [{ contentType: 'terminal', entityId: 'tab-1' }]
        }
      } as never
    })

    expect(session).toBeNull()
  })

  it('prefers the configured target pane over run history', () => {
    const session = findReusableAutomationSession({
      automationId: 'auto-1',
      agentId: 'claude',
      worktreeId: 'wt-1',
      currentRunId: 'run-current',
      targetPaneKey: splitPaneKey,
      runs: [run({ id: 'run-new', terminalSessionId: 'tab-1', createdAt: 2 })],
      state: {
        agentStatusByPaneKey: agentStatusesFrom({
          [paneKey]: status(),
          [splitPaneKey]: status({ paneKey: splitPaneKey })
        }),
        ptyIdsByTabId: { 'tab-1': ['pty-1', 'pty-right'] },
        terminalLayoutsByTabId: {
          'tab-1': { ptyIdsByLeafId: { [leafId]: 'pty-1', [splitLeafId]: 'pty-right' } }
        },
        unifiedTabsByWorktree: {
          'wt-1': [{ contentType: 'terminal', entityId: 'tab-1' }]
        }
      } as never
    })

    expect(session).toEqual({ tabId: 'tab-1', ptyId: 'pty-right', paneKey: splitPaneKey })
  })

  it('reuses a configured user-opened pane with no run history', () => {
    const session = findReusableAutomationSession({
      automationId: 'auto-1',
      agentId: 'claude',
      worktreeId: 'wt-1',
      currentRunId: 'run-current',
      targetPaneKey: paneKey,
      runs: [],
      state: {
        agentStatusByPaneKey: agentStatusesFrom({ [paneKey]: status() }),
        ptyIdsByTabId: { 'tab-1': ['pty-1'] },
        terminalLayoutsByTabId: { 'tab-1': { ptyIdsByLeafId: { [leafId]: 'pty-1' } } },
        unifiedTabsByWorktree: {
          'wt-1': [{ contentType: 'terminal', entityId: 'tab-1' }]
        }
      } as never
    })

    expect(session).toEqual({ tabId: 'tab-1', ptyId: 'pty-1', paneKey })
  })

  it('falls back to run history when the configured pane is gone', () => {
    const session = findReusableAutomationSession({
      automationId: 'auto-1',
      agentId: 'claude',
      worktreeId: 'wt-1',
      currentRunId: 'run-current',
      targetPaneKey: 'tab-closed:33333333-3333-4333-8333-333333333333',
      runs: [run({ id: 'run-new', terminalSessionId: 'tab-1', createdAt: 2 })],
      state: {
        agentStatusByPaneKey: agentStatusesFrom({ [paneKey]: status() }),
        ptyIdsByTabId: { 'tab-1': ['pty-1'] },
        terminalLayoutsByTabId: { 'tab-1': { ptyIdsByLeafId: { [leafId]: 'pty-1' } } },
        unifiedTabsByWorktree: {
          'wt-1': [{ contentType: 'terminal', entityId: 'tab-1' }]
        }
      } as never
    })

    expect(session).toEqual({ tabId: 'tab-1', ptyId: 'pty-1', paneKey })
  })

  it('does not use a configured pane from a tab outside the worktree', () => {
    const session = findReusableAutomationSession({
      automationId: 'auto-1',
      agentId: 'claude',
      worktreeId: 'wt-1',
      currentRunId: 'run-current',
      targetPaneKey: `tab-other:${leafId}`,
      runs: [],
      state: {
        agentStatusByPaneKey: agentStatusesFrom({
          [`tab-other:${leafId}`]: status({ paneKey: `tab-other:${leafId}` })
        }),
        ptyIdsByTabId: { 'tab-other': ['pty-x'] },
        terminalLayoutsByTabId: { 'tab-other': { ptyIdsByLeafId: { [leafId]: 'pty-x' } } },
        unifiedTabsByWorktree: {
          'wt-1': [{ contentType: 'terminal', entityId: 'tab-1' }]
        }
      } as never
    })

    expect(session).toBeNull()
  })

  it('does not use a configured pane whose PTY is no longer live', () => {
    const session = findReusableAutomationSession({
      automationId: 'auto-1',
      agentId: 'claude',
      worktreeId: 'wt-1',
      currentRunId: 'run-current',
      targetPaneKey: paneKey,
      runs: [],
      state: {
        agentStatusByPaneKey: agentStatusesFrom({ [paneKey]: status() }),
        ptyIdsByTabId: { 'tab-1': ['pty-other'] },
        terminalLayoutsByTabId: { 'tab-1': { ptyIdsByLeafId: { [leafId]: 'pty-1' } } },
        unifiedTabsByWorktree: {
          'wt-1': [{ contentType: 'terminal', entityId: 'tab-1' }]
        }
      } as never
    })

    expect(session).toBeNull()
  })

  it('does not use a configured pane whose agent is not reusable', () => {
    const session = findReusableAutomationSession({
      automationId: 'auto-1',
      agentId: 'claude',
      worktreeId: 'wt-1',
      currentRunId: 'run-current',
      targetPaneKey: paneKey,
      runs: [],
      state: {
        agentStatusByPaneKey: agentStatusesFrom({ [paneKey]: status({ state: 'blocked' }) }),
        ptyIdsByTabId: { 'tab-1': ['pty-1'] },
        terminalLayoutsByTabId: { 'tab-1': { ptyIdsByLeafId: { [leafId]: 'pty-1' } } },
        unifiedTabsByWorktree: {
          'wt-1': [{ contentType: 'terminal', entityId: 'tab-1' }]
        }
      } as never
    })

    expect(session).toBeNull()
  })

  function reuseWithStatus(overrides: Partial<AgentStatusEntry>) {
    return findReusableAutomationSession({
      automationId: 'auto-1',
      agentId: 'claude',
      worktreeId: 'wt-1',
      currentRunId: 'run-current',
      runs: [run({ id: 'run-new', terminalSessionId: 'tab-1', createdAt: 2 })],
      state: {
        agentStatusByPaneKey: agentStatusesFrom({ [paneKey]: status(overrides) }),
        ptyIdsByTabId: { 'tab-1': ['pty-1'] },
        terminalLayoutsByTabId: { 'tab-1': { ptyIdsByLeafId: { [leafId]: 'pty-1' } } },
        unifiedTabsByWorktree: {
          'wt-1': [{ contentType: 'terminal', entityId: 'tab-1' }]
        }
      } as never
    })
  }

  // A busy agent used to fall through to a fresh session, which is the pane a scheduled
  // nudge most often needs to reach — the paste queues behind the running turn.
  it('reuses a working agent so the prompt queues behind its turn', () => {
    expect(reuseWithStatus({ state: 'working' })).toEqual({
      tabId: 'tab-1',
      ptyId: 'pty-1',
      paneKey
    })
  })

  // Why these stay rejected: the pane is sitting at a prompt expecting one specific
  // answer, so a pasted automation prompt would be submitted as that answer.
  it('rejects a pane that is waiting on a person', () => {
    expect(reuseWithStatus({ state: 'blocked' })).toBeNull()
    expect(reuseWithStatus({ state: 'waiting' })).toBeNull()
    expect(reuseWithStatus({ interactivePrompt: 'Allow this command?' })).toBeNull()
  })
})
