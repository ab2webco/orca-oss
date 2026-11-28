import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { formatFleet } from './orchestrator-game-fleet-format'
import { gameFleetReportOf } from '../../shared/orchestrator-game-fleet-verbs'
import { gameFleetDroppedOf } from './orchestrator-game-fleet-dropped'
import { DEFAULT_GAME_LEAD } from '../../shared/orchestrator-game-lead'
import { LEAD, fakeClient, member, run, stateWith } from './orchestrator-game-fleet-test-fixtures'

const dropped = [
  member({
    paneKey: 'tab-8:plain',
    displayName: 'orca-914',
    worktree: { id: 'wt-914', branch: 'fabolivark/orca-914', displayName: 'orca-914' },
    found: true
  }),
  member({
    paneKey: 'remote-found:env_m1:tab:leaf',
    displayName: 'scout',
    remote: { host: 'm1', environmentId: 'env_m1', stateKnown: true }
  })
]

// Why: a dropped agent still runs, and the lead needs its name to adopt it again (ORCA-1485).
describe('orca game fleet lists the sessions the lead dropped (ORCA-1485)', () => {
  const saved = { ...process.env }

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    process.env.ORCA_WORKTREE_ID = 'wt1'
    process.env.ORCA_TERMINAL_HANDLE = 'term_lead'
    process.env.ORCA_PANE_KEY = 'tab:lead'
  })

  afterEach(() => {
    process.env = { ...saved }
    process.exitCode = undefined
    vi.restoreAllMocks()
  })

  it('names each one, its host and how to bring it back, outside the member table', () => {
    const state = {
      lead: DEFAULT_GAME_LEAD,
      agents: [LEAD] as never,
      droppedAgents: dropped as never
    }
    const fleet = { ...gameFleetReportOf(state), ...gameFleetDroppedOf(state) }

    expect(fleet.rows).toEqual([])
    expect(fleet.dropped).toEqual([
      { name: 'orca-914', ticket: 'ORCA-914', host: null, branch: 'fabolivark/orca-914' },
      { name: 'scout', ticket: null, host: 'm1', branch: null }
    ])
    expect(formatFleet(fleet).split('\n').slice(1)).toEqual([
      'Dropped: 2 · still running, out of the fleet · `orca game adopt <name>` brings one back',
      'orca-914 (ORCA-914) on local · fabolivark/orca-914',
      'scout on m1'
    ])
  })

  it('carries them in the json, and prints nothing for a fleet with no drops', async () => {
    await run(
      'game fleet',
      fakeClient(stateWith({ agents: [LEAD], droppedAgents: dropped })).client
    )
    const result = () => JSON.parse(String(vi.mocked(console.log).mock.calls.at(-1)?.[0])).result
    expect(result().dropped.map((one: { name: string }) => one.name)).toEqual(['orca-914', 'scout'])

    await run('game fleet', fakeClient(stateWith({ agents: [LEAD] })).client)

    expect(result()).not.toHaveProperty('dropped')
    expect(formatFleet(gameFleetReportOf({ agents: [LEAD] as never }))).not.toContain('Dropped')
  })
})
