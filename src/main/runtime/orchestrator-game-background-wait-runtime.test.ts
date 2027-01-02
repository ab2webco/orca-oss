import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AgentHookServer, _internals } from '../agent-hooks/server'
import { buildBody, PANE, postHookEvent, RUNNING_SHELL } from '../agent-hooks/server.test-fixtures'
import { OrcaRuntimeService } from './orca-runtime'
import { gameFleetOf } from './orchestrator-game-fleet'
import {
  remoteGameMembersOf,
  type RemoteGameMemberSource
} from './orchestrator-game-remote-members'
import { parseRemoteMemberAgent } from '../../shared/orchestrator-game-remote-agent'
import { gameFleetRowOf } from '../../shared/orchestrator-game-fleet-verbs'
import { gamePushPlanOf } from '../../shared/orchestrator-game-push-plan'
import { DEFAULT_GAME_LEAD } from '../../shared/orchestrator-game-lead'

vi.mock('../telemetry/client', () => ({ track: vi.fn() }))
vi.mock('../telemetry/cohort-classifier', () => ({
  getCohortAtEmit: () => ({ nth_repo_added: 2 })
}))

beforeEach(() => _internals.resetCachesForTests())
afterEach(() => vi.restoreAllMocks())

const WAIT_LOOP = 'until s=$(orca game state --json); do sleep 60; done'

// Claude's hooks for a member that starts a CI wait in a background shell and ends its turn (ORCA-1618).
const TURN_WITH_BACKGROUND_WAIT: Record<string, unknown>[] = [
  { hook_event_name: 'UserPromptSubmit', prompt: 'Work on ORCA-1618' },
  {
    hook_event_name: 'PreToolUse',
    tool_name: 'Bash',
    tool_input: { command: WAIT_LOOP, run_in_background: true }
  },
  { hook_event_name: 'PostToolUse', tool_name: 'Bash', tool_input: { command: WAIT_LOOP } },
  {
    hook_event_name: 'Stop',
    last_assistant_message: 'PR is open and CI is running. A background wait will tell me.',
    background_tasks: [RUNNING_SHELL]
  }
]

const source: RemoteGameMemberSource = {
  dispatchId: 'ctx_1618',
  taskTitle: 'ORCA-1618 background wait',
  hostName: 'imac',
  environmentId: 'env_imac',
  remoteTerminalHandle: 'term_member',
  remoteWorktreeId: null,
  stage: 'agent_started',
  lastActivityAt: null,
  createdAt: '2026-12-07 13:00:00',
  finished: false,
  ticketDone: false,
  earlierLead: false,
  launch: null
}

async function serverAfter(payloads: Record<string, unknown>[]): Promise<AgentHookServer> {
  const server = new AgentHookServer()
  await server.start({ env: 'production' })
  for (const payload of payloads) {
    expect((await postHookEvent(server, buildBody(payload))).status).toBe(204)
  }
  return server
}

function hostOf(server: AgentHookServer): OrcaRuntimeService {
  const runtime = new OrcaRuntimeService(null, undefined, {
    getAgentStatusSnapshot: () => server.getStatusSnapshot()
  })
  vi.spyOn(runtime, 'getTerminalPaneKey').mockReturnValue(PANE)
  return runtime
}

// Why through JSON: federationShow carries the host's reading to the home as a wire payload.
async function homeReadingOf(server: AgentHookServer) {
  const relayed = await hostOf(server).getFederatedMemberAgent('term_member')
  const agent = parseRemoteMemberAgent(JSON.parse(JSON.stringify(relayed)))
  const [member] = await remoteGameMembersOf([source], {
    showOf: async () => ({ branch: 'orca-1618', title: null, liveness: 'running', agent }),
    reviewOf: async () => null
  })
  return member!
}

async function localReadingOf(server: AgentHookServer) {
  const [row] = server.getStatusSnapshot()
  const [member] = await gameFleetOf({
    agents: [
      {
        paneKey: PANE,
        parentPaneKey: 'tab:lead',
        state: row!.state,
        agentType: 'claude',
        displayName: 'ORCA-1618 background wait',
        taskTitle: null,
        toolName: row!.toolName ?? null,
        updatedAt: row!.receivedAt,
        ...(row!.backgroundOnly ? { backgroundOnly: true as const } : {})
      }
    ],
    members: [],
    leaderPaneKey: 'tab:lead',
    teamHandles: null,
    terminalHandleOf: () => 'term_member',
    activityOf: () => null,
    readMemberWork: undefined,
    readLinkedStatus: undefined
  })
  return member!
}

describe('a member idle at its prompt with a background wait shell (ORCA-1618)', () => {
  it('pushes the lead a named background wait, not plain working, from a paired host', async () => {
    const server = await serverAfter(TURN_WITH_BACKGROUND_WAIT)
    try {
      const member = await homeReadingOf(server)
      expect(member).toMatchObject({ state: 'working', backgroundWait: true })
      const [entry] = gamePushPlanOf({ lead: DEFAULT_GAME_LEAD, agents: [member] })
      expect(entry!.action).toBe('leave')
      expect(entry!.reason).toMatch(/^at its prompt, waiting on its background task for \d+m: /)
    } finally {
      server.stop()
    }
  })

  it('names it in a local fleet row with when its wait began', async () => {
    const server = await serverAfter(TURN_WITH_BACKGROUND_WAIT)
    try {
      const member = await localReadingOf(server)
      expect(member).toMatchObject({ state: 'working', backgroundWait: true })
      const row = gameFleetRowOf(member, undefined, undefined, member.hookAt! + 125 * 60_000)
      expect(row.backgroundWaitSince).toBe(new Date(member.hookAt!).toISOString())
      expect(row.next).toMatch(/waiting on its background task for 2h 5m: /)
    } finally {
      server.stop()
    }
  })

  it('keeps a member still in its turn plain working', async () => {
    const server = await serverAfter(TURN_WITH_BACKGROUND_WAIT.slice(0, 2))
    try {
      for (const member of [await homeReadingOf(server), await localReadingOf(server)]) {
        expect(member.state).toBe('working')
        expect(member).not.toHaveProperty('backgroundWait')
        const [entry] = gamePushPlanOf({ lead: DEFAULT_GAME_LEAD, agents: [member] })
        expect(entry).toMatchObject({ action: 'leave', reason: 'working' })
      }
    } finally {
      server.stop()
    }
  })

  it('reads plain working from an older host that sends no background field', async () => {
    const server = await serverAfter(TURN_WITH_BACKGROUND_WAIT)
    try {
      const relayed = await hostOf(server).getFederatedMemberAgent('term_member')
      const { backgroundOnly: _new, ...older } = relayed!
      const [member] = await remoteGameMembersOf([source], {
        showOf: async () => ({
          branch: 'orca-1618',
          title: null,
          liveness: 'running',
          agent: parseRemoteMemberAgent(JSON.parse(JSON.stringify(older)))
        }),
        reviewOf: async () => null
      })
      expect(member).not.toHaveProperty('backgroundWait')
      expect(gamePushPlanOf({ lead: DEFAULT_GAME_LEAD, agents: [member!] })[0]).toMatchObject({
        action: 'leave',
        reason: 'working'
      })
    } finally {
      server.stop()
    }
  })
})
