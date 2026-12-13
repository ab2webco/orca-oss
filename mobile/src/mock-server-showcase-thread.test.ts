import { afterEach, describe, expect, it, vi } from 'vitest'
import type { WebSocket } from 'ws'
import { MOBILE_TEAM_THREAD_RUNTIME_CAPABILITY } from '../../src/shared/protocol-version'
import type { RpcClient } from './transport/rpc-client'
import type { RpcResponse } from './transport/types'

afterEach(() => {
  vi.unstubAllEnvs()
  vi.resetModules()
})

// Why the phone's own readers: a mock shape the phone cannot read would show a screen no host sends.
async function showcaseHost() {
  vi.stubEnv('MOCK_SCENARIO', 'showcase')
  const { handleRequest } = await import('../scripts/mock-server-rpc-handlers')
  const drawer = await import('./team-drawer/team-drawer-rpc')
  const { teamLeadViewOf } = await import('./team-drawer/team-drawer-model')
  const { teamThreadPeopleOf } = await import('./team-drawer/team-thread-people')
  const ws = { readyState: 1, OPEN: 1, once: () => {}, send: () => {} } as unknown as WebSocket
  const ask = (method: string, params?: Record<string, unknown>): Promise<RpcResponse> =>
    new Promise((resolve) => {
      handleRequest({ id: method, method, params }, (one) => resolve(one as RpcResponse), ws)
    })
  const client = {
    sendRequest: (method: string, params?: Record<string, unknown>) => ask(method, params)
  } as unknown as RpcClient
  const { worktrees } = (await ask('worktree.ps')).result as {
    worktrees: { worktreeId: string; isActive?: boolean }[]
  }
  const worktreeId = (worktrees.find((one) => one.isActive) ?? worktrees[0]).worktreeId
  const lead = { worktreeId, terminalHandle: 'term-lead' }
  const thread = async () => {
    const read = await drawer.readLeadInboxThreads(client, lead)
    if (read.status !== 'ok') {
      throw new Error('the mock refused the Inbox')
    }
    return read.team
  }
  return { ask, client, lead, drawer, thread, teamLeadViewOf, teamThreadPeopleOf, worktreeId }
}

describe('mock host Team thread (ORCA-1702)', () => {
  it('advertises the Thread capability and sends the whole thread to a caller that asks', async () => {
    const { ask, thread } = await showcaseHost()
    const { capabilities } = (await ask('status.get')).result as { capabilities: string[] }
    const read = await thread()

    expect(capabilities).toContain(MOBILE_TEAM_THREAD_RUNTIME_CAPABILITY)
    expect(read.fromThreads).toBe(false)
    expect(read.posts.map((post) => post.kind)).toEqual([
      'started',
      'question',
      'note',
      'blocked',
      'note',
      'ready',
      'memory',
      'question'
    ])
    expect(read.posts.find((post) => post.kind === 'memory')?.lesson).toEqual({
      kind: 'achievement',
      count: 2
    })
  })

  it("matches Vega's ready post to its PR row, with the size the card shows", async () => {
    const { ask, teamLeadViewOf, teamThreadPeopleOf, worktreeId } = await showcaseHost()
    const state = (await ask('game.state', { worktreeId })).result
    const view = teamLeadViewOf(state, new Set(), null, Date.now(), { sceneArt: false })

    expect(teamThreadPeopleOf(view!).prByTicket.get('LUM-21')).toMatchObject({
      label: '#45',
      repo: 'lumen/lumen-app',
      diff: { additions: 184, deletions: 37, files: 9 }
    })
  })

  it("answers Pico's waiting question once, and adds the person's post", async () => {
    const { client, lead, drawer, thread } = await showcaseHost()

    await drawer.replyInTeamThread(client, lead, { id: 'm-14-2', text: 'Last 200 posts' })
    await expect(
      drawer.replyInTeamThread(client, lead, { id: 'm-14-2', text: 'again' })
    ).rejects.toThrow('That question is not waiting any more.')
    await drawer.postInTeamThread(client, lead, { text: 'Ship dark mode first.' })
    const posts = (await thread()).posts

    expect(posts.find((post) => post.id === 'm-14-2')?.waiting).toBe(false)
    expect(posts.slice(-2)).toMatchObject([
      { author: { kind: 'lead' }, replyTo: 'm-14-2', body: 'Last 200 posts' },
      { author: { kind: 'owner' }, body: 'Ship dark mode first.' }
    ])
  })
})
