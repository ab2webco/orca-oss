import { afterEach, expect, it, vi } from 'vitest'

const callMock = vi.fn()
vi.mock('../format', () => ({ printResult: vi.fn() }))
vi.mock('../selectors', () => ({ getTerminalHandle: vi.fn() }))

import { printResult } from '../format'
import { ORCHESTRATION_HANDLERS } from './orchestration'

afterEach(() => {
  vi.clearAllMocks()
  callMock.mockReset()
})

async function lineFor(type: string, lifecycle?: Record<string, unknown>): Promise<string> {
  callMock.mockResolvedValueOnce({
    result: {
      relay: {
        messageId: 'relay_1',
        sequence: 2,
        dispatchId: 'ctx_1',
        destination: 'run_home',
        accepted: true
      },
      ...(lifecycle ? { lifecycle } : {})
    }
  })
  const flags = new Map([
    ['from', 'term_member'],
    ['subject', 'ORCA-1 done'],
    ['type', type]
  ])
  if (type === 'worker_done') {
    flags.set('outcome', 'succeeded')
  }
  await ORCHESTRATION_HANDLERS['orchestration send']({
    flags,
    client: { call: callMock },
    cwd: '/tmp/repo',
    json: false
  } as never)
  const [response, , format] = vi.mocked(printResult).mock.calls.at(-1)!
  return (format as (result: unknown) => string)((response as { result: unknown }).result)
}

// Why: a paired-host member read 'Queued' after Run home had settled its worker_done, and sent it twice (ORCA-1762).
it('says a worker_done Run home settled was delivered, not queued', async () => {
  const line = await lineFor('worker_done', { action: 'completed', authority: 'run_home' })
  expect(line).toMatch(/^Delivered relay_1 to Run home: it settled Dispatch ctx_1 as completed/)
  expect(line).toContain('Do not send it again')
  expect(line).not.toContain('Queued')
})

it('names a failed settlement as failed', async () => {
  await expect(
    lineFor('worker_done', { action: 'failed', authority: 'run_home' })
  ).resolves.toContain('settled Dispatch ctx_1 as failed')
})

it('says an older Run home did not confirm a report this host settled', async () => {
  const line = await lineFor('worker_done', {
    action: 'completed',
    authority: 'worker_server_legacy'
  })
  expect(line).toContain('Queued relay_1 for Run home (Dispatch ctx_1)')
  expect(line).toContain('does not confirm reports')
  expect(line).toContain('do not send it again')
})

it('says when Run home collects mail that waits on no settlement', async () => {
  await expect(lineFor('escalation')).resolves.toBe(
    "Queued relay_1 for Run home (Dispatch ctx_1): Run home collects this host's mail every second while it can reach it."
  )
})
