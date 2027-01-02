import { describe, expect, it } from 'vitest'
import { gameFleetReportOf } from './orchestrator-game-fleet-verbs'
import { gameStopTargetsOf } from './orchestrator-game-stop-targets'
import { DEFAULT_GAME_LEAD } from './orchestrator-game-lead'
import type { GameAgent } from './orchestrator-game-state'

const NOW = Date.parse('2027-01-01T20:00:00Z')
const HOUR = 60 * 60_000

const member = (overrides: Partial<GameAgent>): GameAgent => ({
  paneKey: 'tab-1:leaf-1',
  displayName: 'ORCA-900 checkout',
  agentType: 'claude',
  state: 'working',
  toolName: null,
  isLeader: false,
  isMember: true,
  terminalHandle: 'term_old',
  ...overrides
})

// Why: a ticket moved to another machine leaves its first member asleep on the old one (ORCA-1839).
const moved = (): GameAgent[] => [
  member({ state: 'done', asleepHandle: 'term_old', hookAt: NOW - 261 * HOUR }),
  member({
    paneKey: 'remote:ctx_live',
    terminalHandle: undefined,
    hookAt: NOW - 2 * 60_000,
    remote: { host: 'second host', environmentId: 'env-2', stateKnown: true }
  })
]

const fleetOf = (agents: GameAgent[]) => gameFleetReportOf({ agents, lead: DEFAULT_GAME_LEAD }, NOW)

describe('a ticket held by two members', () => {
  it('names the live member on the old row and offers the stop that frees only the old one', () => {
    const rows = fleetOf(moved()).rows
    const old = rows.find((row) => row.phase === 'asleep')
    const live = rows.find((row) => row.phase === 'working')

    expect(old?.sameTicketAs).toBe('ORCA-900 checkout on second host')
    expect(old?.next).toBe(
      'ORCA-900 has 2 members; ORCA-900 checkout on second host is the live one: free this one with orca game stop tab-1:leaf-1'
    )
    expect(live?.sameTicketAs).toBeNull()
    expect(live?.next).toBe('wait')
  })

  it('offers a stop key that names the old member alone', () => {
    const agents = moved()
    const { targets, ambiguous } = gameStopTargetsOf({ agents, lead: DEFAULT_GAME_LEAD }, [
      'tab-1:leaf-1'
    ])

    expect(ambiguous).toEqual([])
    expect(targets.map((target) => target.agent.paneKey)).toEqual(['tab-1:leaf-1'])
  })

  it('leaves members of different tickets alone', () => {
    const [old, live] = moved()
    const rows = fleetOf([old, { ...live, displayName: 'ORCA-901 sala' }]).rows

    expect(rows.map((row) => row.sameTicketAs)).toEqual([null, null])
    expect(rows.find((row) => row.phase === 'asleep')?.next).toMatch(/orca terminal wake/)
  })

  describe('when neither holder is less live than the other', () => {
    const pair = (a: Partial<GameAgent>, b: Partial<GameAgent>) =>
      fleetOf([
        member({ hookAt: NOW - 60_000, ...a }),
        member({
          paneKey: 'tab-2:leaf-2',
          terminalHandle: 'term_second',
          hookAt: NOW - 60_000,
          ...b
        })
      ]).rows

    it('names the newer working member on the older one and tells neither to stop', () => {
      const rows = pair({}, { hookAt: NOW - 1000 })

      expect(rows.map((row) => row.sameTicketAs)).toEqual(['ORCA-900 checkout', null])
      expect(rows[0]?.next).not.toMatch(/orca game stop/)
    })

    it.each([
      ['the waiting one is newer', NOW - 1000, NOW - 120_000],
      ['the working one is newer', NOW - 120_000, NOW - 1000]
    ])(
      'keeps a working member and a waiting one, %s, on their own next',
      (_, waitingAt, workingAt) => {
        const rows = pair({ state: 'waiting', hookAt: waitingAt }, { hookAt: workingAt })

        expect(rows.every((row) => row.sameTicketAs !== undefined)).toBe(true)
        expect(rows.filter((row) => row.sameTicketAs !== null)).toHaveLength(1)
        expect(rows.some((row) => /orca game stop/.test(row.next))).toBe(false)
      }
    )
  })
})
