import { describe, expect, it } from 'vitest'
import { GameLeads } from './orchestrator-game-leads'

function listedWith(read: 'readable' | 'unreadable' | 'throws') {
  const game = new GameLeads({
    projectOf: async () => ({
      key: 'repo:a',
      isMember: false,
      memberTicket: null,
      lead: { handle: 'term_a', paneKey: 'pane-a' }
    }),
    isLive: () => true,
    isRunning: async () => true,
    paneUnreadable: async () => {
      if (read === 'throws') {
        throw new Error('terminal_gone')
      }
      return read === 'unreadable'
    }
  })
  return game
    .register({ terminalHandle: 'term_a', project: 'orca-oss', label: 'Run home' })
    .then(() => game.list())
}

// Why (ORCA-1479): a lead listed only because its pane cannot be read, as over a down SSH relay, had no way out.
describe('game.leads marks a lead whose pane Orca cannot read', () => {
  it('lists a lead whose pane it reads as it did', async () => {
    const { leads } = await listedWith('readable')
    expect(leads).toHaveLength(1)
    expect(leads[0]).not.toHaveProperty('unproven')
  })

  it.each(['unreadable', 'throws'] as const)(
    'marks a pane whose read %s unproven',
    async (read) => {
      const { leads } = await listedWith(read)
      expect(leads[0]).toMatchObject({ handle: 'term_a', unproven: true })
    }
  )
})
