// Runs under `claude plugin test`: a member's perfect merge, seen by its lead between two polls of
// `game state`, opens no pane: the host saves the play for the Team panel (ORCA-1053). The offers
// the old countdown kept are sent to the host once, which pays each as a saved play.
import { describe, expect, mock } from 'claude-code/testing'
import { test } from './test-budget'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

import { ARCADE_OFFERS_KEY, ARCADE_OFFERS_MIGRATED_KEY } from '../hooks/arcade-unlock'
import { POLL_EVERY_MS } from '../hooks/fleet-sync'

const review = (perfectMerge?: boolean) => ({
  provider: 'github',
  number: 41,
  title: 'feat: x',
  url: 'https://github.com/o/r/pull/41',
  state: perfectMerge === undefined ? 'open' : 'merged',
  ci: 'success',
  ...(perfectMerge === undefined ? {} : { perfectMerge })
})

const member = (patch: Record<string, unknown> = {}) => ({
  paneKey: 'p-12',
  displayName: 'ORCA-12',
  agentType: 'claude',
  state: 'working',
  toolName: null,
  isLeader: false,
  isMember: true,
  worktree: { id: 'wt-12', branch: 'feat/orca-12', displayName: 'orca-12' },
  review: review(),
  ...patch
})

const WAITING = {
  paneKey: 't:scribe',
  displayName: 'scribe',
  agentType: 'claude',
  state: 'waiting',
  toolName: null,
  isLeader: false
}

type World = {
  agents: unknown[]
  role: string
  rewards: boolean
  opened: { id: string; title?: string; focus?: boolean }[]
  store: Map<string, unknown>
  merges?: unknown[]
  /** Each `orca game arcade` call, and the exit code it answers with. */
  arcadeRuns: string[][]
  arcadeExit: number
}

const start = async ($: Engine, on: On, patch: Partial<World> = {}) => {
  const clock = mock.clock(on, { now: Date.UTC(2026, 9, 27, 12) })
  mock.env(on, { ORCA_GAME_CLI: '/opt/orca/bin/orca', ORCA_GAME_LOCALE: 'en' })
  const world: World = {
    agents: [member()],
    role: 'lead',
    rewards: true,
    opened: [],
    store: new Map(),
    arcadeRuns: [],
    arcadeExit: 0,
    ...patch
  }
  on('session.start', ($s, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/w' }))
  on('session.root', () => ({ value: '/w' }))
  on('session.id', () => ({ value: 's1' }))
  on('store.get', ($s, e) => ({ value: world.store.get(e.key) }))
  on('store.set', ($s, e) => {
    world.store.set(e.key, e.value)
    return { value: undefined }
  })
  on('ui.render', () => ({ type: 'Text', props: {}, children: [] }) as never)
  on('ui.status', () => ({ value: undefined }))
  on('ui.toast', () => ({ value: undefined }))
  on('ui.open', ($s, e) => {
    world.opened.push(e)
    return { value: { isPlaced: true } }
  })
  on('ui.panes', () => ({ value: [] }))
  on('process.run', ($s, e) => {
    if (e.argv[1] === 'game' && e.argv[2] === 'arcade') {
      world.arcadeRuns.push(e.argv.slice(1))
      const result = { ok: true, paid: 2, arcade: { credits: 2, offer: null } }
      return {
        value: {
          exitCode: world.arcadeExit,
          stdout: world.arcadeExit === 0 ? JSON.stringify({ id: 'a', ok: true, result }) : '',
          stderr: world.arcadeExit === 0 ? '' : 'Unknown command: game arcade',
          isStdoutTruncated: false,
          isStderrTruncated: false
        }
      }
    }
    return {
      value: {
        exitCode: 0,
        stdout: JSON.stringify({
          id: 'x',
          ok: true,
          result: {
            config: { scene: 'vigilante', rewards: world.rewards },
            sources: {},
            warnings: [],
            worktree: { id: 'wt-main', path: '/w', branch: 'main', displayName: 'main' },
            agents: world.agents,
            review: null,
            workItem: null,
            links: [],
            role: world.role,
            ...(world.merges === undefined ? {} : { merges: world.merges })
          }
        }),
        stderr: '',
        isStdoutTruncated: false,
        isStderrTruncated: false
      }
    }
  })
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/w' })
  await clock.settle()
  return { clock, world }
}

// Why every pane: the mod has no pane of its own since ORCA-1055, so any open is wrong.
const panes = (world: World) => world.opened

describe("a member's perfect merge", () => {
  test('opens no pane, with no countdown: the host saves the play', async ($, on) => {
    const { clock, world } = await start($, on)
    world.agents = [member({ review: review(true) })]
    await clock.advance(POLL_EVERY_MS * 4)
    expect(panes(world)).toEqual([])
  })

  test('never takes the keyboard while a teammate needs the user', async ($, on) => {
    const { clock, world } = await start($, on, { agents: [member(), WAITING] })
    world.agents = [member({ review: review(true) }), WAITING]
    await clock.advance(POLL_EVERY_MS)
    expect(panes(world)).toEqual([])
  })
})

const KEPT = ['perfect-merge:github#7@wt-3', 'perfect-merge:gitlab#9@wt-4']
const kept = () => new Map<string, unknown>([[ARCADE_OFFERS_KEY, KEPT]])
const MIGRATE = ['game', 'arcade', 'migrate', '--offers', JSON.stringify(KEPT), '--json']

describe('the offers the old countdown kept', () => {
  test('go to the host once from the lead pane, which pays each as a saved play', async ($, on) => {
    const { clock, world } = await start($, on, { store: kept() })
    await clock.advance(POLL_EVERY_MS * 3)
    expect(world.arcadeRuns).toEqual([MIGRATE])
    expect(world.store.get(ARCADE_OFFERS_MIGRATED_KEY)).toBe(true)
  })

  test('are never sent again once the host took them', async ($, on) => {
    const store = kept()
    store.set(ARCADE_OFFERS_MIGRATED_KEY, true)
    const { clock, world } = await start($, on, { store })
    await clock.advance(POLL_EVERY_MS)
    expect(world.arcadeRuns).toEqual([])
  })

  // Why: an Orca older than `game arcade` keeps no credits; the offers wait for one that does.
  test('wait for a later session when Orca is too old to take them', async ($, on) => {
    const { clock, world } = await start($, on, { store: kept(), arcadeExit: 1 })
    await clock.advance(POLL_EVERY_MS * 3)
    expect(world.arcadeRuns).toEqual([MIGRATE])
    expect(world.store.get(ARCADE_OFFERS_MIGRATED_KEY)).toBeUndefined()
  })

  test("are not sent from a member's pane", async ($, on) => {
    const own = await start($, on, { role: 'member', store: kept() })
    await own.clock.advance(POLL_EVERY_MS)
    expect(own.world.arcadeRuns).toEqual([])
  })

  test('are not sent when the terminal kept none', async ($, on) => {
    const { clock, world } = await start($, on)
    await clock.advance(POLL_EVERY_MS)
    expect(world.arcadeRuns).toEqual([])
  })
})

describe('/orca-game:demo offer', () => {
  test('points to the Team panel and opens no pane', async ($, on) => {
    const { world } = await start($, on, { agents: [] })
    const said = await $.command.run({ command: 'orca-game:demo', args: 'offer' } as never)
    expect(JSON.stringify(said)).toContain('Team panel')
    expect(panes(world)).toEqual([])
  })
})
