import { EventEmitter } from 'node:events'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Socket } from 'node:net'
import { UnixSocketTransport } from './unix-socket-transport'

class FakeSocket extends EventEmitter {
  destroyed = false
  writable = true
  readonly writes: string[] = []
  ended = false
  idle: (() => void) | null = null

  setEncoding(): void {}
  setNoDelay(): void {}
  setTimeout(_ms: number, onIdle: () => void): void {
    this.idle = onIdle
  }

  end(): this {
    this.ended = true
    return this
  }

  write(data: string): boolean {
    this.writes.push(data)
    return true
  }

  destroy(): this {
    if (!this.destroyed) {
      this.destroyed = true
      this.writable = false
      this.emit('close')
    }
    return this
  }
}

type UnixSocketTransportInternals = {
  handleConnection(socket: Socket): void
}

describe('UnixSocketTransport', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('clears request keepalive timers when the socket closes before a reply', () => {
    const transport = new UnixSocketTransport({
      endpoint: '/tmp/orca-runtime-rpc-test.sock',
      kind: 'unix',
      keepaliveIntervalMs: 100
    })
    const socket = new FakeSocket()
    let aborted = false

    transport.onMessage((_msg, _reply, context) => {
      context?.signal?.addEventListener(
        'abort',
        () => {
          aborted = true
        },
        { once: true }
      )
      context?.startKeepalive()
    })

    ;(transport as unknown as UnixSocketTransportInternals).handleConnection(
      socket as unknown as Socket
    )
    socket.emit('data', '{"id":"pending","method":"wait"}\n')

    vi.advanceTimersByTime(100)
    expect(socket.writes).toHaveLength(1)

    socket.destroy()
    expect(aborted).toBe(true)

    vi.advanceTimersByTime(500)
    expect(socket.writes).toHaveLength(1)
  })

  it('answers a request the idle timer cuts instead of closing it silently (ORCA-1580)', () => {
    const transport = new UnixSocketTransport({
      endpoint: '/tmp/orca-runtime-rpc-test.sock',
      kind: 'unix'
    })
    const socket = new FakeSocket()
    let aborted = false
    transport.onMessage((_msg, _reply, context) => {
      context?.signal?.addEventListener('abort', () => {
        aborted = true
      })
    })
    ;(transport as unknown as UnixSocketTransportInternals).handleConnection(
      socket as unknown as Socket
    )
    socket.emit('data', '{"id":"req-rotate","method":"game.rotateLead"}\n')

    socket.idle?.()

    expect(socket.writes).toHaveLength(1)
    expect(JSON.parse(socket.writes[0])).toMatchObject({
      id: 'req-rotate',
      ok: false,
      error: { code: 'runtime_request_cut', data: { method: 'game.rotateLead' } }
    })
    expect(socket.ended).toBe(true)
    expect(socket.destroyed).toBe(false)
    expect(aborted).toBe(true)
  })

  it('still closes an idle connection with nothing in flight', () => {
    const transport = new UnixSocketTransport({
      endpoint: '/tmp/orca-runtime-rpc-test.sock',
      kind: 'unix'
    })
    const socket = new FakeSocket()
    transport.onMessage((_msg, reply) => reply('{"id":"done","ok":true}'))
    ;(transport as unknown as UnixSocketTransportInternals).handleConnection(
      socket as unknown as Socket
    )
    socket.emit('data', '{"id":"done","method":"status.get"}\n')

    socket.idle?.()

    expect(socket.writes).toEqual(['{"id":"done","ok":true}\n'])
    expect(socket.destroyed).toBe(true)
  })
})
