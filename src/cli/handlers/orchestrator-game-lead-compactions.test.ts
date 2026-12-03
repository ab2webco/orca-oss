import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORCHESTRATOR_GAME_HANDLERS } from './orchestrator-game'
import { ORCHESTRATOR_GAME_FLEET_HANDLERS } from './orchestrator-game-fleet'
import { LEAD, fakeClient, stateWith } from './orchestrator-game-fleet-test-fixtures'
import { formatGameHandoff, gameHandoffOf } from './orchestrator-game-handoff'

const COUNTED = { sessionId: 'session-a', count: 2, lastAt: '2026-12-03T10:01:00.000Z' }
const COUNTED_LINE =
  'Lead compactions: 2 in this conversation (session-a), the last at 2026-12-03T10:01:00.000Z'
const UNKNOWN_LINE =
  "Lead compactions: unknown, since no PostCompact hook reached this lead's host for its conversation"

describe('the lead compaction count in game state, fleet and handoff (ORCA-1338)', () => {
  const saved = { ...process.env }
  let output: string[] = []

  beforeEach(() => {
    output = []
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      output.push(line)
    })
    process.env.ORCA_WORKTREE_ID = 'wt1'
    process.env.ORCA_TERMINAL_HANDLE = 'term_lead'
    delete process.env.ORCA_GAME_ROLE
  })

  afterEach(() => {
    vi.restoreAllMocks()
    process.env = { ...saved }
  })

  const leadState = (leadCompactions: unknown) =>
    stateWith({
      role: 'lead',
      agents: [LEAD],
      config: { mode: 'on', scene: 'office' },
      sources: { mode: 'project' },
      warnings: [],
      ...(leadCompactions === undefined ? {} : { leadCompactions })
    })

  async function printed(
    command: 'game state' | 'game fleet',
    leadCompactions: unknown
  ): Promise<string[]> {
    output = []
    const { client } = fakeClient(leadState(leadCompactions))
    const handlers =
      command === 'game state' ? ORCHESTRATOR_GAME_HANDLERS : ORCHESTRATOR_GAME_FLEET_HANDLERS
    await handlers[command]({ flags: new Map(), client, cwd: '/repo', json: false })
    return output.join('\n').split('\n')
  }

  it.each(['game state', 'game fleet'] as const)(
    '%s names the count, says unknown when the host counted none, and stays quiet for an older host',
    async (command) => {
      expect(await printed(command, COUNTED)).toContain(COUNTED_LINE)
      expect(await printed(command, null)).toContain(UNKNOWN_LINE)
      expect((await printed(command, undefined)).join('\n')).not.toContain('Lead compactions')
    }
  )

  it('the handoff names the outgoing lead compactions, so the next lead knows why it took over', () => {
    const text = (leadCompactions: unknown) =>
      formatGameHandoff(gameHandoffOf(leadState(leadCompactions) as never, null, null, 0))

    expect(text(COUNTED)).toContain(COUNTED_LINE)
    expect(text(null)).toContain(UNKNOWN_LINE)
    expect(text(undefined)).not.toContain('Lead compactions')
  })
})
