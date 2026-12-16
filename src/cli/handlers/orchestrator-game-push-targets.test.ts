import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import {
  LEAD,
  fakeClient,
  member,
  merged,
  methods,
  run,
  stateWith
} from './orchestrator-game-fleet-test-fixtures'

const saved = { ...process.env }
let output: string[] = []
const printed = () => JSON.parse(output.join('')).result

beforeEach(() => {
  output = []
  vi.spyOn(console, 'log').mockImplementation((line: string) => {
    output.push(line)
  })
  process.env.ORCA_WORKTREE_ID = 'wt1'
  process.env.ORCA_TERMINAL_HANDLE = 'term_lead'
  process.env.ORCA_PANE_KEY = 'tab:lead'
  delete process.env.ORCA_GAME_LOCALE
  delete process.env.ORCA_GAME_ROLE
})

afterEach(() => {
  vi.restoreAllMocks()
  process.env = { ...saved }
})

const idle = (ticket: string, handle: string) =>
  member({ paneKey: `pane_${ticket}`, displayName: ticket, state: 'done', terminalHandle: handle })

function pushState(agents: unknown[]) {
  return stateWith({
    agents: [LEAD, ...agents],
    lead: { autostart: false, cap: 2, agent: 'claude', pushPrompt: 'Go on {id}' }
  })
}

const sentTo = (calls: [string, unknown][]) =>
  calls
    .filter(([method]) => method === 'terminal.send')
    .map(([, params]) => (params as { terminal: string }).terminal)

// Why: `game push` took no ticket, so pushing one idle member pushed them all (ORCA-1707).
it('push <ticket> sends the continue prompt to that member only', async () => {
  const { client, calls } = fakeClient(
    pushState([idle('CIN-1', 'term_1'), idle('CIN-2', 'term_2')])
  )

  await run('game push', client, [['tickets', 'cin-2']])

  expect(sentTo(calls)).toEqual(['term_2'])
  expect(printed().members.map((entry: { row: { ticket: string } }) => entry.row.ticket)).toEqual([
    'CIN-2'
  ])
})

it('push with several keys pushes each one named', async () => {
  const { client, calls } = fakeClient(
    pushState([idle('CIN-1', 'term_1'), idle('CIN-2', 'term_2'), idle('CIN-3', 'term_3')])
  )

  await run('game push', client, [['tickets', 'CIN-1,CIN-3']])

  expect(sentTo(calls)).toEqual(['term_1', 'term_3'])
})

it('push with no key still pushes every idle member', async () => {
  const { client, calls } = fakeClient(
    pushState([idle('CIN-1', 'term_1'), idle('CIN-2', 'term_2')])
  )

  await run('game push', client)

  expect(sentTo(calls)).toEqual(['term_1', 'term_2'])
})

it('refuses a key that names no member and sends nothing', async () => {
  const { client, calls } = fakeClient(pushState([idle('CIN-1', 'term_1')]))

  await expect(run('game push', client, [['tickets', 'CIN-1,CIN-9']])).rejects.toThrow(
    'Nothing pushed: CIN-9 names no member.'
  )
  expect(sentTo(calls)).toEqual([])
})

it('refuses a ticket two members share, naming each one by its own key', async () => {
  const { client, calls } = fakeClient(
    pushState([
      idle('CIN-1', 'term_1'),
      member({ paneKey: 'pane_b', displayName: 'CIN-1', state: 'done', terminalHandle: 'term_b' })
    ])
  )

  await expect(run('game push', client, [['tickets', 'CIN-1']])).rejects.toThrow(
    'CIN-1 names 2 members; use one key: CIN-1 pane_CIN-1, CIN-1 pane_b'
  )
  expect(sentTo(calls)).toEqual([])
})

it('refuses an empty key list instead of pushing everyone', async () => {
  const { client, calls } = fakeClient(pushState([idle('CIN-1', 'term_1')]))

  await expect(run('game push', client, [['tickets', true]])).rejects.toThrow(
    'Name the members to push'
  )
  expect(methods(calls)).toEqual(['game.state'])
})

it('reports a named member that is not idle as left, and sends nothing', async () => {
  const { client, calls } = fakeClient(
    pushState([
      member({ paneKey: 'w', displayName: 'CIN-2', state: 'working', terminalHandle: 'term_2' })
    ])
  )

  await run('game push', client, [['tickets', 'CIN-2']])

  expect(sentTo(calls)).toEqual([])
  expect(printed().members).toEqual([
    expect.objectContaining({ action: 'leave', reason: 'working', sent: false })
  ])
})

it('reports a named member that has finished as left, and sends nothing', async () => {
  const { client, calls } = fakeClient(
    pushState([{ ...idle('CIN-9', 'term_9'), review: merged }, idle('CIN-1', 'term_1')])
  )

  await run('game push', client, [['tickets', 'CIN-9']])

  expect(sentTo(calls)).toEqual([])
  expect(printed().members).toEqual([
    expect.objectContaining({ action: 'leave', reason: 'finished', sent: false })
  ])
})
