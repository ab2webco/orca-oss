import { afterEach, expect, it, vi } from 'vitest'

const callMock = vi.fn()
vi.mock('../format', () => ({ printResult: vi.fn() }))
vi.mock('../selectors', () => ({ getTerminalHandle: vi.fn() }))

import { ORCHESTRATION_HANDLERS } from './orchestration'

afterEach(() => {
  callMock.mockReset()
})

function send(to: string | boolean | undefined, type = 'status') {
  const flags = new Map<string, string | boolean>([
    ['from', 'term_lead'],
    ['subject', 'Status'],
    ['type', type]
  ])
  if (to !== undefined) {
    flags.set('to', to)
  }
  return ORCHESTRATION_HANDLERS['orchestration send']({
    flags,
    client: { call: callMock },
    cwd: '/tmp/repo',
    json: false
  } as never)
}

// Why: `send --to ''` printed 'Sent msg_…' to the default recipient (ORCA-1707).
it.each([[''], ['   '], [true]])('refuses --to %j and sends nothing', async (to) => {
  await expect(send(to)).rejects.toThrow('--to is empty')
  expect(callMock).not.toHaveBeenCalled()
})

it('still refuses a group address for a lifecycle message', async () => {
  await expect(send('@workers', 'worker_done')).rejects.toThrow('cannot target a group address')
  expect(callMock).not.toHaveBeenCalled()
})

it('sends to the named recipient, and leaves to unset when --to is left out', async () => {
  callMock.mockResolvedValue({ result: { message: { id: 'msg_1' } } })
  await send('term_member')
  await send(undefined)
  expect(callMock.mock.calls.map(([, params]) => (params as { to?: string }).to)).toEqual([
    'term_member',
    undefined
  ])
})
