import { describe, expect, it } from 'vitest'
import { AgentSessionJournalStore } from './agent-session-journal-store'
import type { ProjectedJournalRow } from './claude-sdk-journal-projection'

const row = (itemId: string, text: string): ProjectedJournalRow => ({
  itemId,
  body: { kind: 'message', role: 'assistant', blocks: [{ type: 'text', text }] },
  turnScope: { kind: 'thread' }
})

function store() {
  return new AgentSessionJournalStore('session-1', () => 7, 'epoch-1')
}

describe('AgentSessionJournalStore', () => {
  it('keeps a revised row in its place and bumps its revision', () => {
    const journal = store()
    journal.write([row('a', 'one'), row('b', 'two')])
    const batch = journal.write([row('a', 'one, revised')])

    expect(batch?.cursor).toEqual({ epoch: 'epoch-1', sequence: 2 })
    expect(batch?.items).toEqual([
      expect.objectContaining({ itemId: 'a', revision: 2, sequence: 1, observedAt: 7 })
    ])
    expect(journal.page({ direction: 'tail', limit: 10 }).items.map((item) => item.itemId)).toEqual(
      ['a', 'b']
    )
  })

  it('pages the tail, older rows before a cursor, and rows written after one', () => {
    const journal = store()
    journal.write([row('a', '1')])
    journal.write([row('b', '2')])
    journal.write([row('c', '3')])
    journal.write([row('a', '1 again')])

    const tail = journal.page({ direction: 'tail', limit: 2 })
    const before = journal.page({
      direction: 'before',
      cursor: { epoch: 'epoch-1', sequence: 3 },
      limit: 5
    })
    const after = journal.page({
      direction: 'after',
      cursor: { epoch: 'epoch-1', sequence: 2 },
      limit: 5
    })

    expect(tail.items.map((item) => item.itemId)).toEqual(['b', 'c'])
    expect(tail.hasOlder).toBe(true)
    expect(tail.window.nextCursor).toEqual({ epoch: 'epoch-1', sequence: 4 })
    expect(before.items.map((item) => item.itemId)).toEqual(['a', 'b'])
    expect(after.items.map((item) => item.itemId)).toEqual(['a', 'c'])
  })

  it('answers a cursor from another epoch with the tail', () => {
    const journal = store()
    journal.write([row('a', '1')])

    const page = journal.page({
      direction: 'after',
      cursor: { epoch: 'old', sequence: 99 },
      limit: 5
    })

    expect(page.items.map((item) => item.itemId)).toEqual(['a'])
    expect(page.epoch).toBe('epoch-1')
  })

  it('records a submission with the write it landed on and publishes it on every page', () => {
    const journal = store()
    const batch = journal.recordSubmission({
      clientMessageId: 'm1',
      fence: 1,
      payloadFingerprint: 'f',
      dispatchState: 'pending',
      providerItemId: null,
      reason: null,
      submittedAt: 7,
      resolvedAt: null
    })

    expect(batch.submissions[0]).toMatchObject({ clientMessageId: 'm1', submittedSequence: 1 })
    expect(journal.page({ direction: 'tail', limit: 5 }).submissions).toHaveLength(1)
    expect(journal.write([])).toBeNull()
  })
})
