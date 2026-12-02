import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createConnection, createServer, type Server, type Socket } from 'node:net'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ORCHESTRATION_CONTRACT_RUNTIME_CAPABILITY } from '../../shared/protocol-version'
import { formatCliError } from '../format'
import { RuntimeClient } from './client'
import {
  classifyLocalRuntimeFailure,
  retryWhileRuntimeBusy,
  RUNTIME_BUSY_RETRY_DELAYS_MS
} from './runtime-busy'
import { RuntimeClientError, RuntimeRpcFailureError } from './types'

const servers = new Set<Server>()
const sockets = new Set<Socket>()

afterEach(async () => {
  for (const socket of sockets) {
    socket.destroy()
  }
  sockets.clear()
  await Promise.all(
    [...servers].map((server) => new Promise<void>((resolve) => server.close(() => resolve())))
  )
  servers.clear()
})

const unavailable = (): RuntimeClientError =>
  new RuntimeClientError(
    'runtime_unavailable',
    'The Orca Lab runtime closed the connection before responding. Restart Orca Lab and try again.'
  )

function deadPid(): number {
  for (let pid = Math.max(200_000, process.pid + 10_000); pid < 2_000_000; pid += 1) {
    try {
      process.kill(pid, 0)
    } catch {
      return pid
    }
  }
  return 2_000_000
}

describe('classifyLocalRuntimeFailure', () => {
  it('calls a turned-away request busy while the runtime process is alive, never "not running"', () => {
    const error = classifyLocalRuntimeFailure(unavailable(), 4242, () => true)
    expect(error).toMatchObject({ code: 'runtime_busy', data: { pid: 4242 } })
    const printed = formatCliError(error)
    expect(printed).toContain('(pid 4242) is alive')
    expect(printed).not.toContain('not running')
    expect(printed).not.toContain('Restart Orca Lab')
  })

  it('keeps "not running" when the process that published the runtime is gone', () => {
    const error = classifyLocalRuntimeFailure(unavailable(), 4242, () => false)
    expect(error).toMatchObject({ code: 'runtime_unavailable' })
    expect(formatCliError(error)).toContain('Orca Lab is not running')
  })

  it('keeps whether the request was sent, so a mutation still knows it never reached Orca', () => {
    const refused = new RuntimeClientError('runtime_unavailable', 'connect ECONNREFUSED', {
      requestSent: false
    })
    expect(classifyLocalRuntimeFailure(refused, 4242, () => true)).toMatchObject({
      code: 'runtime_busy',
      data: { requestSent: false }
    })
  })

  it('leaves a timeout to the hang record', () => {
    const timeout = new RuntimeClientError('runtime_timeout', 'Timed out')
    expect(classifyLocalRuntimeFailure(timeout, 4242, () => true)).toBe(timeout)
  })
})

describe('retryWhileRuntimeBusy', () => {
  it('sends a read again while the runtime is busy, local or remote, then returns its answer', async () => {
    const waits: number[] = []
    const attempt = vi
      .fn<() => Promise<string>>()
      .mockRejectedValueOnce(new RuntimeClientError('runtime_busy', 'busy'))
      .mockRejectedValueOnce(new RuntimeClientError('remote_runtime_busy', 'busy'))
      .mockResolvedValueOnce('fleet')
    await expect(
      retryWhileRuntimeBusy(attempt, async (ms) => {
        waits.push(ms)
      })
    ).resolves.toBe('fleet')
    expect(waits).toEqual([...RUNTIME_BUSY_RETRY_DELAYS_MS])
  })

  it('does not retry an Orca that is not running', async () => {
    const attempt = vi.fn<() => Promise<string>>().mockRejectedValue(unavailable())
    await expect(retryWhileRuntimeBusy(attempt, async () => undefined)).rejects.toMatchObject({
      code: 'runtime_unavailable'
    })
    expect(attempt).toHaveBeenCalledTimes(1)
  })
})

describe('formatCliError for a paired host', () => {
  it('never says "not running" when the command went to a remote host', () => {
    const failure = new RuntimeRpcFailureError({
      id: 'r1',
      ok: false,
      error: { code: 'runtime_unavailable', message: 'The host runtime did not answer.' },
      _meta: { runtimeId: 'remote-1' }
    })
    const printed = formatCliError(failure, { remote: true })
    expect(printed).toContain('The paired Orca Lab host did not answer')
    expect(printed).not.toContain('not running')
    expect(formatCliError(unavailable(), { remote: true })).not.toContain('not running')
  })

  it('prints a remote transport failure as the transport reported it', () => {
    const printed = formatCliError(
      new RuntimeClientError(
        'remote_runtime_unavailable',
        'Could not connect to the remote Orca runtime.'
      ),
      { remote: true }
    )
    expect(printed).toBe('Could not connect to the remote Orca runtime.')
  })
})

// Why: Unix domain sockets in temp dirs do not listen the same way on Windows.
describe.skipIf(process.platform === 'win32')('RuntimeClient against a full runtime socket', () => {
  /** A runtime whose one connection slot is taken, so Node drops every new client unanswered (ORCA-830). */
  async function fullRuntime(pid: number): Promise<{ userDataPath: string; drops: () => number }> {
    const userDataPath = mkdtempSync(join(tmpdir(), 'orca-runtime-busy-'))
    const endpoint = join(userDataPath, 'runtime.sock')
    const server = createServer((socket) => {
      sockets.add(socket)
    })
    server.maxConnections = 1
    let dropped = 0
    server.on('drop', () => {
      dropped += 1
    })
    servers.add(server)
    await new Promise<void>((resolve) => server.listen(endpoint, resolve))
    const holder = createConnection(endpoint)
    sockets.add(holder)
    await new Promise<void>((resolve) => holder.once('connect', resolve))
    writeFileSync(
      join(userDataPath, 'orca-runtime.json'),
      JSON.stringify({
        runtimeId: 'runtime-1',
        pid,
        transports: [{ kind: 'unix', endpoint }],
        authToken: 'token',
        startedAt: 1
      })
    )
    return { userDataPath, drops: () => dropped }
  }

  it('reports a live but full runtime as busy after retrying the read', async () => {
    const { userDataPath, drops } = await fullRuntime(process.pid)
    const client = new RuntimeClient(userDataPath, 2_000, null, null)
    const failure = await client
      .call('game.state', {}, { retryWhenBusy: true })
      .catch((error: unknown) => error)
    expect(failure).toMatchObject({ code: 'runtime_busy' })
    expect(formatCliError(failure)).not.toContain('not running')
    expect(drops()).toBe(RUNTIME_BUSY_RETRY_DELAYS_MS.length + 1)
  })

  it('sends a read once when the caller did not ask for retries', async () => {
    const { userDataPath, drops } = await fullRuntime(process.pid)
    const client = new RuntimeClient(userDataPath, 2_000, null, null)
    await expect(client.call('game.state', {})).rejects.toMatchObject({ code: 'runtime_busy' })
    expect(drops()).toBe(1)
  })

  it('never sends an orchestration mutation twice, even when asked to retry', async () => {
    const userDataPath = mkdtempSync(join(tmpdir(), 'orca-runtime-busy-'))
    const endpoint = join(userDataPath, 'runtime.sock')
    let mutationsSeen = 0
    // Why: answers the contract check, then closes on each mutation unanswered, as a full runtime does.
    const server = createServer((socket) => {
      sockets.add(socket)
      socket.once('data', (data) => {
        const request = JSON.parse(String(data).trim()) as { id: string; method: string }
        if (request.method !== 'status.get') {
          mutationsSeen += 1
          socket.destroy()
          return
        }
        socket.write(
          `${JSON.stringify({
            id: request.id,
            ok: true,
            result: { capabilities: [ORCHESTRATION_CONTRACT_RUNTIME_CAPABILITY] },
            _meta: { runtimeId: 'runtime-1' }
          })}\n`
        )
      })
    })
    servers.add(server)
    await new Promise<void>((resolve) => server.listen(endpoint, resolve))
    writeFileSync(
      join(userDataPath, 'orca-runtime.json'),
      JSON.stringify({
        runtimeId: 'runtime-1',
        pid: process.pid,
        transports: [{ kind: 'unix', endpoint }],
        authToken: 'token',
        startedAt: 1
      })
    )
    const client = new RuntimeClient(userDataPath, 2_000, null, null)
    await expect(
      client.call(
        'orchestration.send',
        { to: 'lead', subject: 's', body: 'b' },
        { retryWhenBusy: true }
      )
    ).rejects.toMatchObject({ code: 'runtime_busy' })
    expect(mutationsSeen).toBe(1)
  })

  it('still says not running when the runtime process is gone', async () => {
    const { userDataPath } = await fullRuntime(deadPid())
    const client = new RuntimeClient(userDataPath, 2_000, null, null)
    const failure = await client
      .call('game.state', {}, { retryWhenBusy: true })
      .catch((error: unknown) => error)
    expect(failure).toMatchObject({ code: 'runtime_unavailable' })
    expect(formatCliError(failure)).toContain('Orca Lab is not running')
  })
})
