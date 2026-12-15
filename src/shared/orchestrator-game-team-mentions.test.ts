import { describe, expect, it } from 'vitest'
import {
  gameTeamMentionedTickets,
  gameTeamMentionMatches,
  gameTeamMentionQueryAt
} from './orchestrator-game-team-mentions'

const MEMBERS = [
  { ticket: 'ORCA-1', name: 'Bramble' },
  { ticket: 'ORCA-2', name: 'Nibbles' },
  { ticket: 'ORCA-3', name: null }
]

describe('Team thread @mentions (ORCA-1754)', () => {
  it('finds members by name or ticket, in the order written, never an e-mail address', () => {
    expect(gameTeamMentionedTickets('@nibbles and @ORCA-1, ping', MEMBERS)).toEqual([
      'ORCA-2',
      'ORCA-1'
    ])
    expect(gameTeamMentionedTickets('mail me@Bramble.dev or @Brambles', MEMBERS)).toEqual([])
  })

  it('reads the @word at the caret and lists the members it starts', () => {
    expect(gameTeamMentionQueryAt('hi @Br', 6)).toEqual({ start: 3, query: 'Br' })
    expect(gameTeamMentionQueryAt('a@b', 3)).toBeNull()
    expect(gameTeamMentionMatches(MEMBERS, 'orca-').map((one) => one.ticket)).toEqual([
      'ORCA-1',
      'ORCA-2',
      'ORCA-3'
    ])
    expect(gameTeamMentionMatches(MEMBERS, 'nib').map((one) => one.ticket)).toEqual(['ORCA-2'])
  })
})
