import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'
import { ORCHESTRATOR_GAME_RETIRE_LEAD_HANDLERS } from './orchestrator-game-retire-lead'

function clientWith(answer: unknown) {
  const calls: [string, unknown][] = []
  const client = {
    call: async (method: string, params: unknown) => {
      calls.push([method, params])
      if (answer instanceof Error) {
        throw answer
      }
      return { ok: true, result: answer }
    }
  } as unknown as RuntimeClient
  return { client, calls }
}

const retire = (client: RuntimeClient, lead: string, json = false) =>
  ORCHESTRATOR_GAME_RETIRE_LEAD_HANDLERS['game retire-lead']({
    flags: new Map<string, string | boolean>([['lead', lead]]),
    client,
    cwd: '/repo',
    json
  })

const printed = () => String(vi.mocked(console.log).mock.calls.at(-1)?.[0])

describe('orca game retire-lead (ORCA-1479)', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
  })

  afterEach(() => {
    process.exitCode = undefined
    vi.restoreAllMocks()
  })

  it('retires the named lead and says what it freed', async () => {
    const { client, calls } = clientWith({
      retired: true,
      project: 'orca-oss',
      label: 'Run home',
      handle: 'term_a',
      paneKey: 'tab_a:leaf',
      unboundRuns: ['run_1']
    })

    await retire(client, 'Run home')

    expect(calls).toEqual([['game.leadRetire', { lead: 'Run home' }]])
    expect(printed()).toMatch(/^Run home retired: .*its Run no longer name it/)
    expect(process.exitCode).toBeUndefined()
  })

  it('fails and names the pane while the lead still runs', async () => {
    const { client } = clientWith({ retired: false, reason: 'running', handle: 'term_a' })

    await retire(client, 'orca-oss')

    expect(printed()).toBe(
      'orca-oss not retired: its agent still runs in term_a. End it there first.'
    )
    expect(process.exitCode).toBe(1)
  })

  it('fails while the lead is still being restored after a restart', async () => {
    const { client } = clientWith({ retired: false, reason: 'restoring' })

    await retire(client, 'Run home')

    expect(printed()).toBe(
      'Run home not retired: it is still being restored after the restart. Try again in a minute.'
    )
    expect(process.exitCode).toBe(1)
  })

  it('lists each lead a shared name matches, and retires none', async () => {
    const { client } = clientWith({
      retired: false,
      reason: 'ambiguous',
      matches: [
        { project: 'orca-oss', label: 'Lead' },
        { project: 'site', label: 'Lead' }
      ]
    })

    await retire(client, 'Lead', true)

    const out = JSON.parse(printed()).result
    expect(out).toMatchObject({ retired: false, reason: 'ambiguous' })
    expect(out.matches).toHaveLength(2)
    expect(process.exitCode).toBe(1)
  })

  it('refuses an older Orca by name', async () => {
    const { client } = clientWith(new RuntimeClientError('method_not_found', 'no'))

    await expect(retire(client, 'Run home')).rejects.toThrow(/does not keep game lead retirement/)
  })

  it('asks for a lead when none is named', async () => {
    const { client, calls } = clientWith({})

    await expect(retire(client, '  ')).rejects.toThrow(/Name the lead to retire/)
    expect(calls).toEqual([])
  })
})
