import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { RuntimeClient } from '../runtime-client'
import { LEAD, fakeClient, member, stateWith } from './orchestrator-game-fleet-test-fixtures'

const hostCalls: [string, unknown][] = []
vi.mock('./orchestrator-game-host-client', () => ({
  openHostRuntimeClient: vi.fn(async () => ({
    call: async (method: string, params: unknown) => {
      hostCalls.push([method, params])
      return { id: 'h', ok: true, result: { send: { handle: 'term_far', accepted: true } } }
    }
  }))
}))

import { ORCHESTRATOR_GAME_STEER_HANDLERS } from './orchestrator-game-steer'

const saved = { ...process.env }
let output: string[] = []
const printed = () => JSON.parse(output.join('')).result

beforeEach(() => {
  output = []
  hostCalls.length = 0
  process.exitCode = undefined
  vi.spyOn(console, 'log').mockImplementation((line: string) => {
    output.push(line)
  })
  process.env.ORCA_WORKTREE_ID = 'wt1'
  process.env.ORCA_TERMINAL_HANDLE = 'term_lead'
  process.env.ORCA_PANE_KEY = 'tab:lead'
})

afterEach(() => {
  vi.restoreAllMocks()
  process.env = { ...saved }
  process.exitCode = undefined
})

const run = (
  command: 'game say' | 'game interrupt' | 'game model',
  client: RuntimeClient,
  flags: [string, string][]
) =>
  ORCHESTRATOR_GAME_STEER_HANDLERS[command]({
    flags: new Map(flags),
    client,
    cwd: '/repo',
    json: true
  })

const teamOf = (...agents: unknown[]) => stateWith({ agents: [LEAD, ...agents] })
const busy = (ticket: string, handle: string, over: Record<string, unknown> = {}) =>
  member({ paneKey: `pane_${ticket}`, displayName: ticket, terminalHandle: handle, ...over })
const sends = (calls: [string, unknown][]) =>
  calls.filter(([method]) => method === 'terminal.send').map(([, params]) => params)

it("say <ticket> <text> types the text into that member's pane only, as an agent prompt", async () => {
  const { client, calls } = fakeClient(teamOf(busy('CIN-1', 'term_1'), busy('CIN-2', 'term_2')))

  await run('game say', client, [
    ['member', 'cin-2'],
    ['text', 'Rebase on main first']
  ])

  expect(sends(calls)).toEqual([
    {
      terminal: 'term_2',
      text: 'Rebase on main first',
      enter: true,
      agentPrompt: true,
      client: { id: 'orca-cli', type: 'desktop' }
    }
  ])
  expect(printed()).toMatchObject({
    member: { name: 'CIN-2', ticket: 'CIN-2' },
    outcome: { verb: 'say', done: true },
    line: 'sent'
  })
})

it('refuses a key that names no member of the Run, and sends nothing', async () => {
  const { client, calls } = fakeClient(teamOf(busy('CIN-1', 'term_1')))

  await expect(
    run('game say', client, [
      ['member', 'CIN-9'],
      ['text', 'hi']
    ])
  ).rejects.toThrow("CIN-9 names no member of this lead's Run")
  expect(sends(calls)).toEqual([])
})

it('refuses a session this lead did not launch', async () => {
  const { client, calls } = fakeClient(teamOf(busy('CIN-1', 'term_1', { found: true })))

  await expect(run('game interrupt', client, [['member', 'CIN-1']])).rejects.toThrow(
    'not a member of its Run'
  )
  expect(sends(calls)).toEqual([])
})

it('interrupt sends one Esc to a working member and nothing to an idle one', async () => {
  const { client, calls } = fakeClient(
    teamOf(busy('CIN-1', 'term_1'), busy('CIN-2', 'term_2', { state: 'done' }))
  )

  await run('game interrupt', client, [['member', 'CIN-1']])
  await run('game interrupt', client, [['member', 'CIN-2']])

  expect(sends(calls)).toEqual([
    { terminal: 'term_1', text: '\u001b', client: { id: 'orca-cli', type: 'desktop' } }
  ])
  expect(process.exitCode).toBeUndefined()
})

it('interrupt sends the Esc to a member no fresh hook confirms, never calling it gone', async () => {
  const { client, calls } = fakeClient(teamOf(busy('CIN-3', 'term_3', { restored: true })))

  await run('game interrupt', client, [['member', 'CIN-3']])

  expect(sends(calls)).toEqual([
    { terminal: 'term_3', text: '\u001b', client: { id: 'orca-cli', type: 'desktop' } }
  ])
  expect(printed().line).not.toMatch(/not running/)
  expect(process.exitCode).toBeUndefined()
})

it("reaches a paired host's member through that host, never this home's panes", async () => {
  const far = busy('CIN-3', 'term_far', {
    remote: { host: 'm1', environmentId: 'env_m1', stateKnown: true }
  })
  const { client, calls } = fakeClient(teamOf(far))

  await run('game say', client, [
    ['member', 'CIN-3'],
    ['text', 'Push the fix']
  ])

  expect(sends(calls)).toEqual([])
  expect(
    hostCalls.map(([method, params]) => [method, (params as { terminal: string }).terminal])
  ).toEqual([['terminal.send', 'term_far']])
})

it('model refuses a Codex member with a clear line and a failing exit', async () => {
  const { client, calls } = fakeClient(
    teamOf(busy('CIN-1', 'term_1', { agentType: 'codex', state: 'done' }))
  )

  await run('game model', client, [
    ['member', 'CIN-1'],
    ['model', 'claude-opus-5-5']
  ])

  expect(sends(calls)).toEqual([])
  expect(printed().outcome).toEqual({ verb: 'model', done: false, reason: 'not-claude' })
  expect(process.exitCode).toBe(1)
})
