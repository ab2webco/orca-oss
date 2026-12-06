import { EventEmitter } from 'node:events'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createConnection, type Socket } from 'node:net'
import { UnixSocketTransport } from './unix-socket-transport'

class FakeSocket extends EventEmitter {
  destroyed = false
  writable = true
  readonly writes: string[] = []
  ended = false
  idleMs = 0
  private onIdle: (() => void) | null = null

  setEncoding(): void {}
  setNoDelay(): void {}
  // Like net.Socket: 0 suspends the idle timer, and a call without a callback keeps the old one.
  setTimeout(ms: number, onIdle?: () => void): void {
    this.idleMs = ms
    if (onIdle) {
      this.onIdle = onIdle
    }
  }

  goIdle(): void {
    if (this.idleMs > 0) {
      this.onIdle?.()
    }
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

  it('keeps a slow request without keepalives past the idle window and answers it (ORCA-1016)', () => {
    const transport = new UnixSocketTransport({
      endpoint: '/tmp/orca-runtime-rpc-test.sock',
      kind: 'unix'
    })
    const socket = new FakeSocket()
    let aborted = false
    let replyLater: ((response: string) => void) | null = null
    transport.onMessage((_msg, reply, context) => {
      context?.signal?.addEventListener('abort', () => {
        aborted = true
      })
      replyLater = reply
    })
    ;(transport as unknown as UnixSocketTransportInternals).handleConnection(
      socket as unknown as Socket
    )
    socket.emit('data', '{"id":"req-list","method":"plane.listWorkItems"}\n')

    socket.goIdle()

    expect(socket.destroyed).toBe(false)
    expect(aborted).toBe(false)
    replyLater!('{"id":"req-list","ok":true}')
    expect(socket.writes).toEqual(['{"id":"req-list","ok":true}\n'])
    socket.goIdle()
    expect(socket.destroyed).toBe(true)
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

    socket.goIdle()

    expect(socket.writes).toEqual(['{"id":"done","ok":true}\n'])
    expect(socket.destroyed).toBe(true)
  })
})

describe.skipIf(process.platform === 'win32')('UnixSocketTransport on a real socket', () => {
  let dir = ''
  let transport: UnixSocketTransport | null = null

  afterEach(async () => {
    await transport?.stop()
    transport = null
    rmSync(dir, { recursive: true, force: true })
  })

  async function listen(onMessage: (msg: string, reply: (response: string) => void) => void) {
    dir = mkdtempSync(join(tmpdir(), 'orca-rpc-idle-'))
    const endpoint = join(dir, 'runtime.sock')
    transport = new UnixSocketTransport({ endpoint, kind: 'unix', idleTimeoutMs: 100 })
    transport.onMessage(onMessage)
    await transport.start()
    return endpoint
  }

  it('answers a request that runs past the idle window (ORCA-1016)', async () => {
    const endpoint = await listen((msg, reply) => {
      const { id } = JSON.parse(msg) as { id: string }
      setTimeout(() => reply(JSON.stringify({ id, ok: true, result: { items: 3 } })), 400)
    })
    const client = createConnection(endpoint)
    client.setEncoding('utf8')
    client.write('{"id":"req-list","method":"plane.listWorkItems"}\n')
    const firstLine = await new Promise<string>((resolve) => {
      let buffer = ''
      client.on('data', (chunk: string) => {
        buffer += chunk
        if (buffer.includes('\n')) {
          resolve(buffer.slice(0, buffer.indexOf('\n')))
        }
      })
      client.once('close', () => resolve(buffer))
    })
    client.destroy()

    expect(JSON.parse(firstLine)).toEqual({ id: 'req-list', ok: true, result: { items: 3 } })
  })

  it('still closes a connection that sends no request', async () => {
    const endpoint = await listen(() => {})
    const client = createConnection(endpoint)
    const closedAfterMs = await new Promise<number>((resolve) => {
      const startedAt = Date.now()
      client.once('close', () => resolve(Date.now() - startedAt))
    })
    expect(closedAfterMs).toBeGreaterThanOrEqual(80)
    expect(closedAfterMs).toBeLessThan(2_000)
  })
})
