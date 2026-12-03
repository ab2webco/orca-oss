import { afterEach, describe, expect, it, vi } from 'vitest'
import { makePaneKey } from '../../shared/stable-pane-id'
import {
  resolveRemoteEligibleEvents,
  selectClaudeEventsForVersion
} from '../claude/hook-event-versions'
import type { ClaudeCompaction } from './claude-compaction-tap'
import { AgentHookServer } from './server'

vi.mock('../telemetry/client', () => ({ track: vi.fn() }))
vi.mock('../telemetry/cohort-classifier', () => ({ getCohortAtEmit: vi.fn(() => ({})) }))

const PANE_KEY = makePaneKey('lead-compact', '11111111-1111-4111-8111-111111111111')
const PROMPT_ID = '22222222-2222-4222-8222-222222222222'

const eventNamesOf = (events: readonly { eventName: string }[]): string[] =>
  events.map((one) => one.eventName)

function relayed(hookEventName: string, extra: Record<string, unknown> = {}) {
  return {
    source: 'claude' as const,
    paneKey: PANE_KEY,
    hookEventName,
    providerPromptId: PROMPT_ID,
    compactTrigger: 'auto' as const,
    providerSession: { key: 'session_id' as const, id: 'session-a' },
    payload: { state: 'working', prompt: '', agentType: 'claude' as const },
    ...extra
  }
}

describe("Claude's PostCompact hook counts a compaction on the host (ORCA-1338)", () => {
  const servers: AgentHookServer[] = []

  afterEach(() => {
    for (const server of servers.splice(0)) {
      server.stop()
    }
  })

  function tapped(): { server: AgentHookServer; seen: ClaudeCompaction[] } {
    const server = new AgentHookServer()
    servers.push(server)
    const seen: ClaudeCompaction[] = []
    server.subscribeClaudeCompactions((one) => seen.push(one))
    return { server, seen }
  }

  it('installs PostCompact only for a Claude that tolerates unknown hook keys, never on an unprobed remote', () => {
    expect(eventNamesOf(selectClaudeEventsForVersion('2.1.220'))).toContain('PostCompact')
    expect(eventNamesOf(selectClaudeEventsForVersion('2.1.100'))).not.toContain('PostCompact')
    expect(eventNamesOf(selectClaudeEventsForVersion(null))).not.toContain('PostCompact')
    expect(eventNamesOf(resolveRemoteEligibleEvents(true))).not.toContain('PostCompact')
  })

  it('reports a local auto PostCompact that the status gate drops for want of a PreCompact', async () => {
    const { server, seen } = tapped()
    await server.start({ env: 'production' })
    const env = server.buildPtyEnv()
    const post = (payload: Record<string, unknown>) =>
      fetch(`http://127.0.0.1:${env.ORCA_AGENT_HOOK_PORT}/hook/claude`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Orca-Agent-Hook-Token': env.ORCA_AGENT_HOOK_TOKEN
        },
        body: JSON.stringify({ paneKey: PANE_KEY, payload })
      })

    await post({ hook_event_name: 'Stop', session_id: 'session-a', prompt_id: PROMPT_ID })
    await post({
      hook_event_name: 'PostCompact',
      trigger: 'auto',
      session_id: 'session-a',
      prompt_id: PROMPT_ID
    })
    await post({ hook_event_name: 'PostCompact', trigger: 'manual' })

    expect(seen).toEqual([{ paneKey: PANE_KEY, sessionId: 'session-a' }])
  })

  it('reports a relayed PostCompact once, and never its replay after a reconnect', () => {
    const { server, seen } = tapped()

    server.ingestRemote(relayed('PreCompact'), 'conn-a')
    server.ingestRemote(relayed('PostCompact'), 'conn-a')
    server.ingestRemote(relayed('PostCompact', { isReplay: true }), 'conn-a')
    server.ingestRemote(relayed('PostCompact', { source: 'codex' }), 'conn-a')

    expect(seen).toEqual([{ paneKey: PANE_KEY, sessionId: 'session-a' }])
  })
})
