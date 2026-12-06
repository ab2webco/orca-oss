import { describe, expect, it } from 'vitest'
import { gameRiskAreasOf } from './orchestrator-game-risk-areas'

describe('gameRiskAreasOf (ORCA-1600)', () => {
  it('names each risky area a PR touches, in a fixed order', () => {
    expect(
      gameRiskAreasOf([
        '.github/workflows/pr.yml',
        'src/main/ssh/ssh-connection.ts',
        'src/main/claude-accounts/vault-store.ts',
        'src/cli/handlers/orchestrator-game-lead-watch.ts',
        'src/main/runtime/rpc/methods/game.ts'
      ])
    ).toEqual([
      'accounts and credentials',
      'orchestration and the lead',
      'SSH',
      'remote wire',
      'release and CI'
    ])
  })

  it('reads camelCase names and whole words only', () => {
    expect(gameRiskAreasOf(['src/main/safeStorage.ts'])).toEqual(['accounts and credentials'])
    expect(gameRiskAreasOf(['src/main/ipc/remoteWire.ts'])).toEqual(['remote wire'])
    expect(gameRiskAreasOf(['src/renderer/leaderboard.tsx', 'docs/circle.md'])).toEqual([])
  })

  it('finds nothing in a PR outside the risky areas', () => {
    expect(gameRiskAreasOf(['src/renderer/src/components/sidebar/row.tsx', 'README.md'])).toEqual(
      []
    )
    expect(gameRiskAreasOf([])).toEqual([])
  })
})
