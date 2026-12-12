import { describe, expect, it } from 'vitest'
import {
  gameMemberMcpDefaultOf,
  parseGameMemberMcpDefaults
} from './orchestrator-game-member-mcp-defaults'
import { parseGameLead, resolveGameLead } from './orchestrator-game-lead'

describe('parseGameMemberMcpDefaults', () => {
  it('reads a default and a role per ticket kind, with none and [] meaning no server', () => {
    expect(
      parseGameMemberMcpDefaults(
        {
          default: ['plane', 'tambora'],
          roles: { review: ['sonar'], audit: 'none', captures: [] }
        },
        'k'
      )
    ).toEqual({
      default: ['plane', 'tambora'],
      roles: { review: ['sonar'], audit: [], captures: [] }
    })
  })

  it.each([
    ['not a mapping', ['plane'], 'k must be a mapping'],
    ['an unknown key', { defualt: ['plane'] }, 'k.defualt is not a known setting'],
    [
      'a role that is no ticket kind',
      { roles: { reviewer: ['plane'] } },
      'k.roles.reviewer is not a ticket kind'
    ],
    ['a name with a comma', { default: ['a,b'] }, 'k.default must be none or up to 20'],
    ['a non-string name', { roles: { review: [3] } }, 'k.roles.review must be none or up to 20']
  ])('refuses %s with the key named', (_why, value, message) => {
    expect(parseGameMemberMcpDefaults(value, 'k')).toEqual(expect.stringContaining(message))
  })
})

describe('gameMemberMcpDefaultOf', () => {
  const defaults = { default: ['plane'], roles: { review: ['sonar'], audit: [] } }

  it('takes the role, then the default, then every server', () => {
    expect(gameMemberMcpDefaultOf(defaults, 'review')).toEqual(['sonar'])
    expect(gameMemberMcpDefaultOf(defaults, 'audit')).toEqual([])
    expect(gameMemberMcpDefaultOf(defaults, 'implement')).toEqual(['plane'])
    expect(gameMemberMcpDefaultOf({ roles: { review: ['x'] } }, 'implement')).toBeUndefined()
    expect(gameMemberMcpDefaultOf(undefined, 'review')).toBeUndefined()
  })
})

describe('orchestratorGame.orchestrator.memberMcp', () => {
  it('reaches the lead, and an unreadable value is kept as an error, never dropped', () => {
    expect(resolveGameLead([{ memberMcp: { default: ['plane'] } }]).memberMcp).toEqual({
      default: ['plane']
    })
    const bad = parseGameLead({ memberMcp: { roles: { boss: ['x'] } } } as never)
    expect(bad.value).toEqual({
      memberMcp: {
        error:
          'orchestratorGame.orchestrator.memberMcp.roles.boss is not a ticket kind; use audit, implement, review, captures'
      }
    })
  })

  it('takes no grant from a value it could not read', () => {
    const lead = resolveGameLead([{ memberMcp: { error: 'unreadable' } }])

    expect(gameMemberMcpDefaultOf(lead.memberMcp, 'review')).toBeUndefined()
  })
})
