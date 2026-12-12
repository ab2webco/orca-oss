import { EventEmitter } from 'node:events'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const { handlers, listeners } = vi.hoisted(() => ({
  handlers: new Map<string, (event: unknown, args: unknown) => unknown>(),
  listeners: new Map<string, (event: unknown, args: unknown) => void>()
}))

vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (event: unknown, args: unknown) => unknown) =>
      handlers.set(channel, handler),
    removeHandler: (channel: string) => handlers.delete(channel),
    on: (channel: string, listener: (event: unknown, args: unknown) => void) =>
      listeners.set(channel, listener),
    removeAllListeners: (channel: string) => listeners.delete(channel)
  }
}))

import { registerLocalRuntimeSubscriptions } from './local-runtime-subscriptions'

type Reply = (response: string) => void

function fakeSender() {
  const emitter = new EventEmitter()
  const mainFrame = {}
  const sender = Object.assign(emitter, {
    mainFrame,
    destroyed: false,
    isDestroyed: () => sender.destroyed,
    send: vi.fn()
  })
  return { sender, event: { sender, senderFrame: mainFrame } }
}

function dispatcher() {
  const streams: { reply: Reply; signal: AbortSignal; method: string }[] = []
  return {
    streams,
    dispatchStreaming: vi.fn(
      async (request: { method: string }, reply: Reply, options?: { signal?: AbortSignal }) => {
        streams.push({ reply, signal: options!.signal!, method: request.method })
      }
    )
  }
}

describe('registerLocalRuntimeSubscriptions', () => {
  beforeEach(() => {
    handlers.clear()
    listeners.clear()
  })

  it("delivers each streamed response on the subscription's channel", async () => {
    const rpc = dispatcher()
    registerLocalRuntimeSubscriptions(rpc as never)
    const { sender, event } = fakeSender()

    const result = await handlers.get('runtime:subscribe')?.(event, {
      subscriptionId: 'desktop-1',
      method: 'agentSession.subscribe',
      params: { sessionId: 's' }
    })
    rpc.streams[0].reply(
      JSON.stringify({ id: 'desktop-1', ok: true, result: { type: 'snapshot' } })
    )

    expect(result).toEqual({ subscribed: true })
    expect(rpc.streams[0].method).toBe('agentSession.subscribe')
    expect(sender.send).toHaveBeenCalledWith('runtime:subscription:desktop-1', {
      id: 'desktop-1',
      ok: true,
      result: { type: 'snapshot' }
    })
  })

  it('ends the stream when the window unsubscribes or goes away', async () => {
    const rpc = dispatcher()
    registerLocalRuntimeSubscriptions(rpc as never)
    const { sender, event } = fakeSender()
    await handlers.get('runtime:subscribe')?.(event, { subscriptionId: 'a', method: 'm' })
    await handlers.get('runtime:subscribe')?.(event, { subscriptionId: 'b', method: 'm' })

    listeners.get('runtime:unsubscribe')?.(event, { subscriptionId: 'a' })
    expect(rpc.streams[0].signal.aborted).toBe(true)
    expect(rpc.streams[1].signal.aborted).toBe(false)

    sender.destroyed = true
    sender.emit('destroyed')
    expect(rpc.streams[1].signal.aborted).toBe(true)
    rpc.streams[1].reply('{"ok":true}')
    expect(sender.send).not.toHaveBeenCalled()
  })

  it('refuses a subscription from a frame other than the main one', () => {
    registerLocalRuntimeSubscriptions(dispatcher() as never)
    const { sender } = fakeSender()

    expect(() =>
      handlers.get('runtime:subscribe')?.(
        { sender, senderFrame: {} },
        { subscriptionId: 'a', method: 'm' }
      )
    ).toThrow(/main frame/)
  })
})
