import { describe, expect, it } from 'vitest'
import type { GameInboxMail, GameInboxSource } from './orchestrator-game-inbox'
import { gameInboxThreadsOf } from './orchestrator-game-inbox-threads'
import {
  GAME_TEAM_POSTS_MAX,
  gameInboxThreadsReadOf,
  gameTeamThreadFromThreads,
  gameTeamThreadOf
} from './orchestrator-game-team-thread'

let sequence = 0
const mail = (to: string, from: string, overrides: Partial<GameInboxMail> = {}): GameInboxMail => {
  sequence += 1
  return {
    id: `msg_${sequence}`,
    from_handle: from,
    to_handle: to,
    subject: `s${sequence}`,
    body: `b${sequence}`,
    type: 'status',
    read: 0,
    sequence,
    created_at: `2026-12-11 10:${String(Math.floor(sequence / 60)).padStart(2, '0')}:${String(sequence % 60).padStart(2, '0')}`,
    payload: null,
    ...overrides
  }
}

function source(rows: GameInboxMail[], extra: Partial<GameInboxSource> = {}): GameInboxSource {
  return {
    leadAddresses: ['term_lead', 'run:run_1'],
    members: [
      { ticket: 'ORCA-1', addresses: ['term_1', 'dispatch:d1'] },
      { ticket: 'ORCA-2', addresses: ['term_2', 'dispatch:d2'] }
    ],
    mail: rows,
    ...extra
  }
}

const shape = (posts: ReturnType<typeof gameTeamThreadOf>['posts']) =>
  posts.map((post) => [post.id, post.author, post.ticket, post.kind])

describe('gameTeamThreadOf', () => {
  it("puts every ticket's mail and the lead's in one chat, oldest first", () => {
    sequence = 0
    const rows = [
      mail('dispatch:d1', 'term_lead', { type: 'dispatch', body: 'the whole brief' }),
      mail('dispatch:d2', 'term_lead', { type: 'dispatch' }),
      mail('term_lead', 'term_2', { type: 'question' }),
      mail('run:run_1', 'dispatch:d1', { type: 'merge_ready' }),
      mail('dispatch:d1', 'run:run_1', { subject: 'Re: s4', reply_to: 'msg_4' })
    ]

    const { posts } = gameTeamThreadOf(source(rows))

    expect(shape(posts)).toEqual([
      ['msg_1', { kind: 'lead' }, 'ORCA-1', 'started'],
      ['msg_2', { kind: 'lead' }, 'ORCA-2', 'started'],
      ['msg_3', { kind: 'member', ticket: 'ORCA-2' }, 'ORCA-2', 'question'],
      ['msg_4', { kind: 'member', ticket: 'ORCA-1' }, 'ORCA-1', 'ready'],
      ['msg_5', { kind: 'lead' }, 'ORCA-1', 'note']
    ])
    // Why: a dispatch carries the whole brief; the chat only says work started.
    expect(posts[0]?.body).toBe('')
    expect(posts[4]?.replyTo).toBe('msg_4')
  })

  it("shows a report's envelope summary and its PRs, and marks a refused one as failed", () => {
    sequence = 0
    const envelope = {
      status: 'success',
      summary: 'Fixed two spacing issues.',
      artifacts: [
        { kind: 'pr', ref: 'https://github.com/o/r/pull/7' },
        { kind: 'file', ref: 'notes.md' }
      ]
    }
    const rows = [
      mail('run:run_1', 'dispatch:d1', {
        type: 'worker_done',
        body: 'raw body',
        payload: JSON.stringify({ envelope })
      }),
      mail('run:run_1', 'dispatch:d2', {
        type: 'worker_done',
        payload: JSON.stringify({ _orcaLifecycleRejection: { reason: 'no dispatch' } })
      })
    ]

    const [done, refused] = gameTeamThreadOf(source(rows)).posts

    expect(done).toMatchObject({
      kind: 'report',
      body: 'Fixed two spacing issues.',
      prs: ['https://github.com/o/r/pull/7'],
      failure: null
    })
    expect(refused?.failure).toEqual({ kind: 'rejected', reason: 'no dispatch' })
  })

  it('leaves heartbeats, repeated sends and the owner notes to the lead out, and keeps a rejected heartbeat', () => {
    sequence = 0
    const rows = [
      mail('run:run_1', 'dispatch:d1', { type: 'heartbeat' }),
      mail('run:run_1', 'dispatch:d1', {
        type: 'heartbeat',
        payload: JSON.stringify({ _orcaLifecycleRejection: { reason: 'stale' } })
      }),
      mail('run:run_1', 'dispatch:d1', { type: 'worker_done', subject: 'done', body: 'same' }),
      mail('run:run_1', 'dispatch:d1', { type: 'worker_done', subject: 'done', body: 'same' }),
      mail('term_lead', 'owner', {
        type: 'escalation',
        payload: JSON.stringify({ ownerMemberReply: 'msg_9', text: 'Use 8080' })
      })
    ]

    const { posts } = gameTeamThreadOf(source(rows))

    expect(posts.map((post) => [post.id, post.kind])).toEqual([
      ['msg_2', 'system'],
      ['msg_3', 'report']
    ])
  })

  it("credits the person's words to the person: a reply sent through the lead and an owner-question answer", () => {
    sequence = 0
    const rows = [
      mail('term_lead', 'term_1', { type: 'question', body: 'Which port?' }),
      mail('dispatch:d1', 'run:run_1', {
        subject: 'Re: Question',
        body: '8080',
        thread_id: 'msg_1',
        payload: JSON.stringify({ from: 'owner', replyTo: 'msg_1', text: '8080' })
      }),
      mail('term_lead', 'owner', {
        type: 'escalation',
        subject: 'Owner answered ORCA-2: Ship?',
        body: 'Answer: yes\nQuestion: Ship?',
        payload: JSON.stringify({ ownerQuestionId: 'oq_1', ticket: 'ORCA-2', answer: 'yes' })
      })
    ]

    const { posts } = gameTeamThreadOf(source(rows))

    expect(
      posts.slice(1).map((post) => [post.author, post.ticket, post.body, post.replyTo])
    ).toEqual([
      [{ kind: 'owner' }, 'ORCA-1', '8080', 'msg_1'],
      [{ kind: 'owner' }, 'ORCA-2', 'yes', null]
    ])
    // Why: the owner mail's subject is addressed to the lead, not the person's words.
    expect(posts[2]?.subject).toBe('')
  })

  it("shows the lead's relay of the person's words as one line naming every recipient, not the lead's instruction", () => {
    sequence = 0
    const instruction =
      'Message from the person in the Team thread: "pause the arcade". Reply to your lead confirming you saw it.'
    const rows = [
      mail('term_lead', 'owner', {
        type: 'escalation',
        payload: JSON.stringify({ ownerPost: true, text: 'pause the arcade', ticket: null })
      }),
      mail('term_1', 'term_lead', { subject: 'From the person', body: instruction }),
      // Why a terminal outside the member's addresses: the lead's send names the ticket by its dispatch.
      mail('term_9', 'term_lead', {
        subject: 'From the person',
        body: instruction,
        payload: JSON.stringify({ dispatchId: 'd2' })
      }),
      mail('term_1', 'term_lead', { subject: 'Re: rebase', body: 'Rebase before the PR.' })
    ]

    const { posts } = gameTeamThreadOf(source(rows))

    expect(posts.map((post) => [post.id, post.kind, post.body, post.relayTo ?? null])).toEqual([
      ['msg_1', 'note', 'pause the arcade', null],
      ['msg_2', 'note', '', ['ORCA-1', 'ORCA-2']],
      ['msg_4', 'note', 'Rebase before the PR.', null]
    ])
    expect(posts[1].subject).toBe('')
  })

  it('keeps the same words sent to two members as two posts, one per recipient', () => {
    sequence = 0
    const rows = [
      mail('term_1', 'term_lead', { subject: 'Keep going', body: 'same words' }),
      mail('term_2', 'term_lead', { subject: 'Keep going', body: 'same words' })
    ]

    const { posts } = gameTeamThreadOf(source(rows))

    expect(posts.map((post) => [post.id, post.ticket])).toEqual([
      ['msg_1', 'ORCA-1'],
      ['msg_2', 'ORCA-2']
    ])
  })

  it('marks a question that still waits, even one older than the mail window, so the person can answer it inline', () => {
    sequence = 0
    const old = mail('run:run_1', 'dispatch:d2', { type: 'question', body: 'Old question?' })
    const answered = mail('run:run_1', 'dispatch:d1', { type: 'question' })
    const reply = mail('dispatch:d1', 'run:run_1', { reply_to: answered.id })

    const { posts } = gameTeamThreadOf(source([answered, reply], { pendingQuestions: [old] }))

    expect(posts.map((post) => [post.id, post.waiting])).toEqual([
      [old.id, true],
      [answered.id, false],
      [reply.id, false]
    ])
  })

  it("shows Orca's own notices as system posts, a member's fallback report as a report, and a peer as other", () => {
    sequence = 0
    const rows = [
      mail('run:run_1', 'dispatch:d1', {
        subject: 'Setup failed for worker d1',
        payload: JSON.stringify({ dispatchId: 'd1', setupState: 'failed' })
      }),
      mail('run:run_1', 'term_2', { type: 'escalation', subject: 'report' }),
      mail('run:run_1', 'term_2', { type: 'escalation', subject: 'Blocked on CI' }),
      mail('term_lead', 'term_peer', { subject: 'From the other project' })
    ]

    const { posts } = gameTeamThreadOf(source(rows, { peerLeads: { term_peer: 'site' } }))

    expect(shape(posts)).toEqual([
      ['msg_1', { kind: 'member', ticket: 'ORCA-1' }, 'ORCA-1', 'system'],
      ['msg_2', { kind: 'member', ticket: 'ORCA-2' }, 'ORCA-2', 'report'],
      ['msg_3', { kind: 'member', ticket: 'ORCA-2' }, 'ORCA-2', 'blocked'],
      ['msg_4', { kind: 'other', label: 'lead site' }, null, 'note']
    ])
  })

  it("credits the lead's mail from a terminal handle it no longer answers to: a reminted, rotated or closed pane (ORCA-1742)", () => {
    sequence = 0
    const rows = [
      // The person's post went to a handle the lead had then; the pane now answers as term_lead.
      mail('term_old_lead', 'owner', {
        type: 'escalation',
        subject: 'Owner in the Team thread: Pause the arcade',
        payload: JSON.stringify({ ownerPost: true, text: 'Pause the arcade', ticket: null })
      }),
      mail('owner', 'term_32692a4a', {
        subject: 'Re: Owner in the Team thread: Pause the arcade',
        body: 'Paused.',
        reply_to: 'msg_1'
      }),
      mail('dispatch:d1', 'term_old_lead', { body: 'Rebase on main.' }),
      mail('term_1', 'term_retired_lead', { body: 'Stop and wait.' })
    ]

    const { posts } = gameTeamThreadOf(source(rows))

    expect(posts.map((post) => [post.id, post.author])).toEqual([
      ['msg_1', { kind: 'owner' }],
      ['msg_2', { kind: 'lead' }],
      ['msg_3', { kind: 'lead' }],
      ['msg_4', { kind: 'lead' }]
    ])
  })

  it('keeps a peer lead and a known member as themselves, not as the lead', () => {
    sequence = 0
    const rows = [
      mail('owner', 'term_peer', { subject: 'Re: Owner answered: Ship?' }),
      mail('owner', 'term_1', { subject: 'Re: Owner in the Team thread: Ship?' })
    ]

    const { posts } = gameTeamThreadOf(source(rows, { peerLeads: { term_peer: 'site' } }))

    expect(posts.map((post) => post.author)).toEqual([
      { kind: 'other', label: 'lead site' },
      { kind: 'member', ticket: 'ORCA-1' }
    ])
  })

  it(`keeps the newest ${GAME_TEAM_POSTS_MAX} posts`, () => {
    sequence = 0
    const rows = Array.from({ length: GAME_TEAM_POSTS_MAX + 5 }, () => mail('term_lead', 'term_1'))

    const { posts } = gameTeamThreadOf(source(rows))

    expect(posts).toHaveLength(GAME_TEAM_POSTS_MAX)
    expect(posts.at(-1)?.id).toBe(rows.at(-1)?.id)
  })
})

describe('gameInboxThreadsReadOf', () => {
  it('adds the Team thread only when asked, so a plain Inbox read is unchanged', () => {
    sequence = 0
    const team = source([mail('term_lead', 'term_1')])

    expect(gameInboxThreadsReadOf(team, false)).toEqual(gameInboxThreadsOf(team))
    expect(gameInboxThreadsReadOf(team, true).team?.posts).toHaveLength(1)
    expect(gameInboxThreadsReadOf(null, true)).toEqual({
      threads: [],
      waiting: [],
      answered: [],
      team: { posts: [] }
    })
  })
})

describe('gameTeamThreadFromThreads', () => {
  it("merges an older host's per-ticket threads into one chat, with its waiting questions marked", () => {
    sequence = 0
    const rows = [
      mail('dispatch:d1', 'term_lead', { type: 'dispatch', body: 'brief' }),
      mail('term_lead', 'term_2', { type: 'decision_gate', body: 'Port?' }),
      mail('run:run_1', 'dispatch:d1', { type: 'worker_done' })
    ]
    const inbox = gameInboxThreadsOf(source(rows))

    const { posts } = gameTeamThreadFromThreads(inbox)

    expect(posts.map((post) => [post.id, post.author, post.kind, post.body, post.waiting])).toEqual(
      [
        ['msg_1', { kind: 'lead' }, 'started', '', false],
        ['msg_2', { kind: 'member', ticket: 'ORCA-2' }, 'question', 'Port?', true],
        ['msg_3', { kind: 'member', ticket: 'ORCA-1' }, 'report', 'b3', false]
      ]
    )
  })
})

describe('gameTeamThreadOf: a group chat (ORCA-1754)', () => {
  it("never flags a member's acknowledgement: no badge, no reply, not in Waiting", () => {
    sequence = 0
    const rows = [
      mail('term_lead', 'term_1', {
        type: 'escalation',
        subject: 'Re: Daily',
        body: 'no, thanks, I only wait for CI'
      }),
      mail('term_lead', 'term_2', {
        type: 'escalation',
        subject: 'Port',
        body: 'Which port?',
        payload: JSON.stringify({ options: ['3000 (Recommended)', '8080'] })
      })
    ]

    const { posts } = gameTeamThreadOf(source(rows))
    const waiting = gameInboxThreadsOf(source(rows)).waiting

    expect(posts.map((post) => [post.id, post.kind, post.waiting, post.options])).toEqual([
      ['msg_1', 'note', false, undefined],
      ['msg_2', 'blocked', true, ['3000 (Recommended)', '8080']]
    ])
    expect(waiting.map((item) => item.id)).toEqual(['msg_2'])
  })

  // Why: a polite ask with no "?" is still a real question; it must not hide from Pending.
  it("keeps a member's politely worded question in Waiting with its badge", () => {
    sequence = 0
    const rows = [
      mail('term_lead', 'term_1', {
        type: 'escalation',
        subject: 'Daily',
        body: 'Thanks! Please confirm whether I should rebase onto main or merge it.'
      })
    ]

    const { posts } = gameTeamThreadOf(source(rows))

    expect(posts.map((post) => [post.id, post.kind, post.waiting])).toEqual([
      ['msg_1', 'blocked', true]
    ])
    expect(gameInboxThreadsOf(source(rows)).waiting.map((item) => item.id)).toEqual(['msg_1'])
  })

  it("shows the person's @mention once, to its member, and keeps the lead's note out", () => {
    sequence = 0
    const rows = [
      mail('dispatch:d2', 'term_lead', {
        subject: 'The person wrote to you: Rebase first',
        body: 'Rebase first\n\nThe person wrote this to you by name…',
        payload: JSON.stringify({ from: 'owner', text: 'Rebase first', ownerMention: true })
      }),
      mail('term_lead', 'owner', {
        payload: JSON.stringify({ ownerMention: 'msg_1', ticket: 'ORCA-2', text: 'Rebase first' })
      })
    ]

    const { posts } = gameTeamThreadOf(source(rows))

    expect(
      posts.map((post) => [post.author.kind, post.subject, post.body, post.to, post.relayTo])
    ).toEqual([['owner', '', 'Rebase first', ['ORCA-2'], undefined]])
  })

  it("draws a member's @mention as one post naming who it reached, without the copies", () => {
    sequence = 0
    const rows = [
      mail('term_lead', 'term_1', { body: '@Nibbles can you share the port?' }),
      mail('dispatch:d2', 'term_lead', {
        body: 'copy',
        payload: JSON.stringify({ mentionOf: 'msg_1', from: 'Bramble' })
      })
    ]

    const { posts } = gameTeamThreadOf(source(rows))

    expect(posts.map((post) => [post.id, post.to])).toEqual([['msg_1', ['ORCA-2']]])
  })
})
