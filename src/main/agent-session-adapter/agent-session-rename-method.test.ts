import { describe, expect, it, vi } from 'vitest'
import type { RpcAnyMethod, RpcContext } from '../runtime/rpc/core'
import { agentSessionRpcMethods } from './agent-session-rpc-methods'
import { init, result, send, statusFeedHarness } from './__tests__/status-feed-harness'

function renameHarness(readTitle = vi.fn(async () => 'Generated title')) {
  const h = statusFeedHarness(readTitle)
  const rename = agentSessionRpcMethods(h.registry, h.tabs).find(
    (method) => method.name === 'agentSession.rename'
  ) as RpcAnyMethod
  const call = (params: Record<string, unknown>) =>
    rename.handler(rename.params!.parse(params), {} as RpcContext, () => {})
  return { ...h, call, readTitle }
}

describe('agentSession.rename', () => {
  it("saves the person's name on the tab, and the feed reads it as theirs", async () => {
    const h = renameHarness()
    h.open('chat-0001')
    h.feed.subscribe((event) => h.events.push(event))

    await expect(h.call({ sessionId: 'chat-0001', name: '  Login bug  ' })).resolves.toEqual({
      name: 'Login bug',
      applied: true
    })
    expect(h.tabs.record('chat-0001')).toMatchObject({ title: 'Login bug', titleSource: 'user' })
    expect(h.latest()).toMatchObject({
      conversationName: 'Login bug',
      conversationNameSource: 'user'
    })
  })

  it("keeps the person's name when a tab's old local alias arrives, but lets it replace Claude's title", async () => {
    const h = renameHarness()
    h.open('chat-0002')
    h.tabs.update('chat-0002', { title: 'Generated title' })

    await expect(
      h.call({ sessionId: 'chat-0002', name: 'Old alias', legacyAlias: true })
    ).resolves.toEqual({ name: 'Old alias', applied: true })
    await h.call({ sessionId: 'chat-0002', name: 'Mine' })
    await expect(
      h.call({ sessionId: 'chat-0002', name: 'Older alias', legacyAlias: true })
    ).resolves.toEqual({ name: 'Mine', applied: false })
    expect(h.tabs.record('chat-0002')?.title).toBe('Mine')
  })

  it('changes nothing when the name it expected was already renamed elsewhere', async () => {
    const h = renameHarness()
    h.open('chat-0003')
    await h.call({ sessionId: 'chat-0003', name: 'From phone' })

    await expect(
      h.call({ sessionId: 'chat-0003', name: 'From desktop', expectedName: 'Before' })
    ).resolves.toEqual({ name: 'From phone', applied: false })
    await expect(
      h.call({ sessionId: 'chat-0003', name: 'From desktop', expectedNameSource: null })
    ).resolves.toEqual({ name: 'From phone', applied: false })
    await expect(
      h.call({ sessionId: 'chat-0003', name: 'From desktop', expectedName: 'From phone' })
    ).resolves.toEqual({ name: 'From desktop', applied: true })
  })

  it('refuses a blank name and a chat this host does not hold', async () => {
    const h = renameHarness()
    h.open('chat-0004')

    await expect(h.call({ sessionId: 'chat-0004', name: '   ' })).resolves.toEqual({
      name: null,
      applied: false
    })
    await expect(h.call({ sessionId: 'chat-missing-1', name: 'x' })).resolves.toMatchObject({
      ok: false
    })
  })

  it("stops reading Claude's title once the person named the chat, even 'Claude'", async () => {
    const h = renameHarness()
    const chat = h.open('chat-0005')
    h.feed.subscribe((event) => h.events.push(event))
    await h.call({ sessionId: 'chat-0005', name: 'Claude' })

    await chat.send(send('m1', 'go'))
    h.deliver(init)
    h.deliver(result)
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(h.readTitle).not.toHaveBeenCalled()
    expect(h.latest()).toMatchObject({ conversationName: 'Claude', conversationNameSource: 'user' })
  })
})
