import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from './orca-runtime'
import { readRuntimeMetadata } from './runtime-metadata'
import { OrcaRuntimeRpcServer } from './runtime-rpc'
import { openFramedSession, waitFor } from './runtime-rpc-test-harness'

// ORCA-1650: the CLI (or the SSH bridge's host CLI) closes its socket when it gives up
// on `orca plane list`; the walk across every project must see that as an abort.
describe('OrcaRuntimeRpcServer Unix socket', () => {
  it.each(['plane.listWorkItems', 'plane.searchWorkItems'])(
    'aborts a %s dispatch when its client closes the socket',
    async (method) => {
      const userDataPath = mkdtempSync(join(tmpdir(), 'orca-runtime-rpc-'))
      const runtime = new OrcaRuntimeService()
      const server = new OrcaRuntimeRpcServer({ runtime, userDataPath })
      const dispatcher = server['dispatcher']
      const signals: (AbortSignal | undefined)[] = []
      vi.spyOn(dispatcher, 'dispatch').mockImplementation(async (request, options) => {
        signals.push(options?.signal)
        // Stands in for a walk across many projects: it ends only when aborted.
        await new Promise<void>((resolve) => {
          options?.signal?.addEventListener('abort', () => resolve(), { once: true })
        })
        return {
          id: request.id,
          ok: false,
          error: { code: 'aborted', message: '' },
          _meta: { runtimeId: '' }
        }
      })
      await server.start()
      try {
        const metadata = readRuntimeMetadata(userDataPath)
        const session = openFramedSession(metadata!.transports[0]!.endpoint, {
          id: 'req_list',
          authToken: metadata!.authToken,
          method,
          params: method === 'plane.searchWorkItems' ? { query: 'priority = high' } : {}
        })
        await waitFor(() => signals.length === 1)

        session.socket.destroy()
        await session.done

        await waitFor(() => signals[0]?.aborted === true)
        expect(signals).toHaveLength(1)
      } finally {
        await server.stop()
      }
    }
  )
})
