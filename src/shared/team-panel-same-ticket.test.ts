import { describe, expect, it } from 'vitest'
import type { GameAgent, OrchestratorGameState } from './orchestrator-game-state'
import { teamCardsOf } from './team-panel-member-cards'

const NOW = Date.now()
const HOUR = 3_600_000

const agent = (over: Partial<GameAgent>): GameAgent => ({
  paneKey: 'tab-1:leaf-1',
  displayName: 'ORCA-900 checkout',
  agentType: 'claude',
  state: 'working',
  toolName: null,
  isLeader: false,
  isMember: true,
  terminalHandle: 'term_old',
  hookAt: NOW - 60_000,
  ...over
})

const lead = agent({
  paneKey: 'lead:leaf',
  displayName: 'Alfred',
  isLeader: true,
  isMember: false,
  terminalHandle: 'term_lead'
})

const cardsOf = (...members: GameAgent[]) =>
  teamCardsOf({ agents: [lead, ...members] } as unknown as OrchestratorGameState, new Set())
    ?.members ?? []

// Why (ORCA-1839): a ticket moved to another machine left its first member asleep; only `game fleet` said so.
describe('a Team card for a ticket two members hold', () => {
  const asleep = agent({ state: 'done', asleepHandle: 'term_old', hookAt: NOW - 261 * HOUR })
  const live = agent({
    paneKey: 'remote:ctx_live',
    terminalHandle: undefined,
    remote: { host: 'second host', environmentId: 'env-2', stateKnown: true }
  })

  it('names the live member on the old card and offers to free it', () => {
    const cards = cardsOf(asleep, live)
    const old = cards.find((card) => card.paneKey === asleep.paneKey)
    const kept = cards.find((card) => card.paneKey === live.paneKey)

    expect(old?.sameTicketAs).toEqual({
      name: expect.stringMatching(/ on second host$/),
      free: true
    })
    expect(kept?.sameTicketAs).toBeUndefined()
  })

  it('says it once, without the offer, when both members work', () => {
    const second = agent({ paneKey: 'tab-2:leaf-2', terminalHandle: 'term_2', hookAt: NOW - 1000 })
    const cards = cardsOf(agent({}), second)

    expect(cards.filter((card) => card.sameTicketAs)).toHaveLength(1)
    expect(cards.find((card) => card.sameTicketAs)?.sameTicketAs?.free).toBe(false)
  })

  it('leaves a lone ticket holder unmarked', () => {
    expect(cardsOf(asleep).every((card) => card.sameTicketAs === undefined)).toBe(true)
  })
})
