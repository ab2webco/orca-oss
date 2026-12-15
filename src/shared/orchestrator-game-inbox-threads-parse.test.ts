import { describe, expect, it } from 'vitest'
import { parseGameInboxThreads } from './orchestrator-game-inbox-threads-parse'

const MESSAGE = {
  id: 'msg_1',
  at: '2026-10-29T10:00:00Z',
  from: 'ORCA-1',
  to: 'lead',
  kind: 'question',
  subject: 'Question',
  body: 'Which port?',
  failure: null
}
const ANSWERED = {
  id: 'msg_2',
  ticket: 'ORCA-1',
  kind: 'decision_gate',
  question: 'Merge?',
  answer: 'Yes',
  askedAt: '2026-10-29T10:00:00Z',
  answeredAt: '2026-10-29T10:05:00Z'
}

describe('parseGameInboxThreads', () => {
  it('keeps the readable rows and drops what another build sent malformed', () => {
    expect(
      parseGameInboxThreads({
        threads: [
          { ticket: 'ORCA-1', messages: [MESSAGE, { id: 7 }], last: MESSAGE.at, waiting: 0 },
          { ticket: 3 }
        ],
        waiting: 'nope',
        answered: [ANSWERED, { ...ANSWERED, kind: 'shout' }]
      })
    ).toEqual({
      threads: [{ ticket: 'ORCA-1', messages: [MESSAGE], last: MESSAGE.at, waiting: 0 }],
      waiting: [],
      answered: [ANSWERED]
    })
  })

  it("keeps a waiting question's options and still shows a row whose options are malformed", () => {
    const waiting = {
      id: 'msg_3',
      ticket: 'ORCA-1',
      kind: 'question',
      subject: 'Port',
      body: 'Which port?',
      at: '2026-10-29T10:00:00Z',
      answerer: 'lead'
    }
    expect(
      parseGameInboxThreads({
        threads: [],
        waiting: [
          { ...waiting, options: ['3000', '8080'] },
          { ...waiting, id: 'msg_4', options: 'nope' }
        ],
        answered: []
      }).waiting
    ).toEqual([
      { ...waiting, options: ['3000', '8080'] },
      { ...waiting, id: 'msg_4' }
    ])
  })

  it('reads a non-object result as an empty Inbox', () => {
    expect(parseGameInboxThreads(null)).toEqual({ threads: [], waiting: [], answered: [] })
  })
})

describe('parseGameInboxThreads from an older host (ORCA-1754)', () => {
  it('keeps only real asks in Waiting, so Pending does not count an acknowledgement', () => {
    const item = {
      id: 'w1',
      ticket: 'ORCA-1',
      kind: 'escalation',
      subject: 'Re: Daily',
      body: 'no, thanks, I only wait for CI',
      at: '2026-12-15T10:00:00Z',
      answerer: 'lead'
    }
    const ask = { ...item, id: 'w2', subject: 'Port', body: 'Which port?' }

    expect(parseGameInboxThreads({ waiting: [item, ask] }).waiting.map((one) => one.id)).toEqual([
      'w2'
    ])
  })
})
