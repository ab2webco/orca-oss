// Runs under `claude plugin test`: a member whose lead is on another host is not a lead (ORCA-1044).
import { describe, expect } from 'claude-code/testing'
import { test } from './test-budget'

import type { GameAgent, GameState } from '../types'
import { syncPaneLead } from '../hooks/pane-lead-sync'
import { setLaunchRole } from '../hooks/member-pane'
import { resetQuest } from '../hooks/quest-runtime'
import { quest } from '../hooks/quest-state'

const agent = (patch: Partial<GameAgent>): GameAgent => ({
  paneKey: 'p',
  displayName: 'a',
  agentType: 'claude',
  state: 'working',
  toolName: null,
  isLeader: false,
  ...patch
})

// What an older host answers a remote member: role lead, and every session it found on that host.
const olderHostState: GameState = {
  config: {},
  warnings: [],
  extensions: { scenes: [] },
  links: [],
  activity: null,
  worktree: null,
  agents: [
    agent({ paneKey: 'self', displayName: 'Daisy', isLeader: true }),
    agent({ paneKey: 'f1', displayName: 'Rex', found: true }),
    agent({ paneKey: 'f2', displayName: 'Ivy', found: true })
  ],
  review: null,
  workItem: null,
  role: 'lead'
}

describe('a member whose lead is on another host', () => {
  test('is not the lead, though its host answers it as one', () => {
    resetQuest()
    setLaunchRole('member')
    try {
      syncPaneLead(olderHostState)
      expect(quest.leadState).toBe(undefined)
    } finally {
      setLaunchRole(null)
    }
  })

  test('control: a lead pane keeps its lead state', () => {
    resetQuest()
    syncPaneLead(olderHostState)
    expect(quest.leadState === undefined).toBe(false)
  })
})
