import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'
import { ORCHESTRATOR_GAME_CANCEL_LAUNCH_HANDLERS } from './orchestrator-game-cancel-launch'

function clientAnswering(answer: () => unknown) {
  const calls: [string, unknown][] = []
  const client = {
    call: async (method: string, params: unknown) => {
      calls.push([method, params])
      return { ok: true, result: answer() }
    }
  } as unknown as RuntimeClient
  return { client, calls }
}

const cancel = (client: RuntimeClient, key: string | undefined, json = false) =>
  ORCHESTRATOR_GAME_CANCEL_LAUNCH_HANDLERS['game cancel-launch']({
    flags: new Map<string, string | boolean>(key === undefined ? [] : [['launch', key]]),
    client,
    cwd: '/repo',
    json
  })

describe('orca game cancel-launch (ORCA-1480)', () => {
  const saved = { ...process.env }

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    process.env.ORCA_WORKTREE_ID = 'repo1::/repo'
    process.env.ORCA_TERMINAL_HANDLE = 'term_lead'
  })

  afterEach(() => {
    process.env = { ...saved }
    vi.restoreAllMocks()
  })

  it('asks the runtime to cancel the named launch and says what it waited on', async () => {
    const { client, calls } = clientAnswering(() => ({
      ticket: 'ORCA-6',
      taskId: 'task_6',
      waitedOn: 'the setup slot, held by acme · Arturo · ORCA-4'
    }))

    await cancel(client, ' ORCA-6 ')

    expect(calls).toEqual([
      [
        'game.launchCancel',
        { worktreeId: 'repo1::/repo', terminalHandle: 'term_lead', key: 'ORCA-6' }
      ]
    ])
    expect(vi.mocked(console.log).mock.calls.at(-1)?.[0]).toBe(
      'Cancelled the queued launch of ORCA-6 (it waited on the setup slot, held by acme · Arturo · ORCA-4); its task task_6 ended and nothing starts.'
    )
  })

  it('refuses with no launch named, and names an older Orca Lab that cannot cancel', async () => {
    await expect(cancel(clientAnswering(() => ({})).client, undefined)).rejects.toThrow(
      'Name the launch'
    )
    const old = {
      call: async () => {
        throw new RuntimeClientError('method_not_found', 'game.launchCancel')
      }
    } as unknown as RuntimeClient
    await expect(cancel(old, 'ORCA-6')).rejects.toThrow('Update or restart Orca Lab')
  })
})
