import { describe, expect, it } from 'vitest'
import { claudeMcpGrantArgsOf, parseGameMcpGrant } from './orchestrator-game-member-mcp-grant'

describe('parseGameMcpGrant', () => {
  it('reads a comma list, trimmed and once each, and none as no server', () => {
    expect(parseGameMcpGrant(' plane , tambora,plane')).toEqual(['plane', 'tambora'])
    expect(parseGameMcpGrant('NONE')).toEqual([])
  })

  it('refuses an empty name, a name too long, or more than twenty', () => {
    expect(parseGameMcpGrant('plane,')).toBeNull()
    expect(parseGameMcpGrant('x'.repeat(81))).toBeNull()
    expect(parseGameMcpGrant(Array.from({ length: 21 }, (_, i) => `s${i}`).join(','))).toBeNull()
  })
})

describe('claudeMcpGrantArgsOf', () => {
  it('loads only the file, ignoring every other MCP source', () => {
    expect(claudeMcpGrantArgsOf('/u/g.json')).toEqual([
      '--mcp-config',
      '/u/g.json',
      '--strict-mcp-config'
    ])
  })
})
