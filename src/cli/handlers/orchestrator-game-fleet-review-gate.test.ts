import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORCHESTRATOR_GAME_FLEET_HANDLERS } from './orchestrator-game-fleet'
import {
  LEAD,
  fakeClient,
  member,
  merged,
  stateWith
} from './orchestrator-game-fleet-test-fixtures'

const pr = (number: number, extra: Record<string, unknown>) => ({
  provider: 'github',
  number,
  title: 'x',
  url: `https://github.com/o/r/pull/${number}`,
  state: 'open',
  ci: 'success',
  ...extra
})

// The lead's game.state carries each member PR's gate (ORCA-1515); the fleet shows it per row.
const AGENTS = [
  LEAD,
  member({ paneKey: 'a', displayName: 'CIN-1 A', review: pr(51, { gate: 'findings' }) }),
  member({ paneKey: 'b', displayName: 'CIN-2 B', review: pr(52, { gate: 'clean' }) }),
  member({ paneKey: 'c', displayName: 'CIN-3 C', review: pr(53, {}) }),
  member({ paneKey: 'd', displayName: 'CIN-4 D', review: { ...merged, gate: 'findings' } }),
  member({ paneKey: 'e', displayName: 'CIN-5 E' })
]

describe('orca game fleet review state (ORCA-1519)', () => {
  const saved = { ...process.env }
  let output: string[] = []

  beforeEach(() => {
    output = []
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      output.push(line)
    })
    process.env.ORCA_WORKTREE_ID = 'wt1'
    process.env.ORCA_TERMINAL_HANDLE = 'term_lead'
    process.env.ORCA_PANE_KEY = 'tab:lead'
  })

  afterEach(() => {
    process.env = { ...saved }
    process.exitCode = undefined
    vi.restoreAllMocks()
  })

  const fleet = (json: boolean) =>
    ORCHESTRATOR_GAME_FLEET_HANDLERS['game fleet']({
      flags: new Map(),
      client: fakeClient(stateWith({ agents: AGENTS })).client,
      cwd: '/repo',
      json
    })

  it('--json gives each row its open PR gate, null without one or after a merge', async () => {
    await fleet(true)

    const rows = JSON.parse(output.join('')).result.rows as {
      ticket: string
      reviewGate: unknown
    }[]
    expect(Object.fromEntries(rows.map((row) => [row.ticket, row.reviewGate]))).toEqual({
      'CIN-1': 'findings',
      'CIN-2': 'clean',
      'CIN-3': null,
      'CIN-4': null,
      'CIN-5': null
    })
  })

  it('text prints a REVIEW column after CI', async () => {
    await fleet(false)

    const lines = output.join('\n').split('\n')
    expect(lines.find((line) => line.startsWith('PHASE'))).toMatch(/\bCI\s+REVIEW\s+BRANCH\b/)
    const cell = (ticket: string) =>
      lines.find((line) => line.includes(` ${ticket} `))?.match(/#\d+ \w+\s+\S+\s+(\S+)/)?.[1]
    expect(cell('CIN-1')).toBe('findings')
    expect(cell('CIN-2')).toBe('clean')
    expect(cell('CIN-3')).toBe('-')
    expect(cell('CIN-4')).toBe('-')
  })
})
