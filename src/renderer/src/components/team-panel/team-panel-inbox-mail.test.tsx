// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GameInboxThreads } from '../../../../shared/orchestrator-game-inbox-threads'
import { gameTeamThreadFromThreads } from '../../../../shared/orchestrator-game-team-thread'
import type { GameOwnerQuestion } from '../../../../shared/orchestrator-game-owner-questions'
import type {
  GameInboxThreadsWithTeam,
  GameMemberReply
} from '@/components/game-inbox/game-inbox-threads-client'
import type { GameTeamThreadPeople } from '@/components/game-inbox/GameTeamThreadView'
import { TeamInboxView } from './team-panel-inbox-tab'

// Moved from GameInboxSheet.test.tsx when the Inbox tab replaced the Sheet (ORCA-1072).

vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 80,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        start: index * 80,
        size: 80,
        end: (index + 1) * 80,
        lane: 0
      })),
    measureElement: vi.fn(),
    scrollToIndex: vi.fn()
  })
}))

const AN_HOUR_AGO = new Date(Date.now() - 60 * 60 * 1000).toISOString()

const MAIL: GameInboxThreads = {
  threads: [
    {
      ticket: 'ORCA-12',
      last: AN_HOUR_AGO,
      waiting: 1,
      messages: [
        {
          id: 'm1',
          at: AN_HOUR_AGO,
          from: 'lead',
          to: 'ORCA-12',
          kind: 'dispatch',
          subject: 'Work on ORCA-12',
          body: 'Read your brief.',
          failure: null
        },
        {
          id: 'm2',
          at: AN_HOUR_AGO,
          from: 'ORCA-12',
          to: 'lead',
          kind: 'worker_done',
          subject: 'Rejected worker_done: done',
          body: 'Orca Lab rejected this worker_done',
          failure: { kind: 'rejected', reason: 'summary is empty' }
        }
      ]
    },
    { ticket: 'ORCA-14', last: AN_HOUR_AGO, waiting: 0, messages: [] }
  ],
  waiting: [
    {
      id: 'q1',
      ticket: 'ORCA-12',
      kind: 'question',
      subject: 'Question',
      body: 'Which port?',
      at: AN_HOUR_AGO,
      answerer: 'lead'
    }
  ],
  answered: [
    {
      id: 'q0',
      ticket: 'ORCA-14',
      kind: 'decision_gate',
      question: 'Rebase onto main?',
      answer: 'Yes, rebase.',
      askedAt: AN_HOUR_AGO,
      answeredAt: AN_HOUR_AGO,
      overriddenBy: { text: 'No, merge first.', at: AN_HOUR_AGO }
    }
  ]
}

// Why merged threads: the Team thread an older host gives is enough to drive the view.
const withTeam = (threads: GameInboxThreads): GameInboxThreadsWithTeam => ({
  ...threads,
  team: { ...gameTeamThreadFromThreads(threads), fromThreads: false }
})
const THREADS = withTeam(MAIL)

afterEach(() => {
  cleanup()
})

function renderSheet(
  onReply: (reply: GameMemberReply) => Promise<void> = async () => {},
  undelivered: GameOwnerQuestion[] = [],
  threads: GameInboxThreadsWithTeam = THREADS,
  onDismiss: (settle: { id: string; note: string }) => Promise<void> = async () => {},
  people: GameTeamThreadPeople = { lead: null, byTicket: new Map() },
  onPost: (post: { text: string; ticket?: string }) => Promise<void> = async () => {}
) {
  return render(
    <TeamInboxView
      projectName="orca-oss"
      projectUnread={null}
      answerAgentOf={() => null}
      questions={[]}
      undelivered={undelivered}
      onAnswer={async () => {}}
      otherGroups={[]}
      threads={threads}
      onReply={onReply}
      onDismiss={onDismiss}
      agentQuestions={[]}
      answeredQuestions={[]}
      agentAnswers={[]}
      onOpenAgent={() => {}}
      memberNames={new Map()}
      people={people}
      onPost={onPost}
    />
  )
}

const tab = (view: ReturnType<typeof render>, name: RegExp) => {
  const trigger = view.getByRole('tab', { name })
  act(() => {
    fireEvent.mouseDown(trigger)
    fireEvent.click(trigger)
  })
  return trigger
}

describe("Inbox tab: the lead's mail", () => {
  // Why (ORCA-1100): the Inbox read "answered" while the lead never got the answer.
  it('shows under For you an answer that has not reached the lead yet', () => {
    const view = renderSheet(undefined, [
      {
        id: 'oq_9',
        ticket: 'ORCA-1039',
        question: 'Does the warning still show?',
        options: [],
        context: null,
        askedAt: AN_HOUR_AGO,
        answer: { text: 'No', at: AN_HOUR_AGO, undelivered: true }
      }
    ])

    const notice = view.getByTestId('game-inbox-undelivered')
    // Why: retries stop after about 10 minutes, so the notice promises only the hand-over a lead's register makes.
    expect(notice.textContent).toContain(
      'Your answer has not reached the lead yet. Orca delivers it as soon as a lead takes it.'
    )
    expect(notice.textContent).not.toMatch(/retry/i)
    expect(within(notice).getByText('ORCA-1039')).toBeTruthy()
    expect(within(notice).getByText('Does the warning still show?')).toBeTruthy()
  })

  it('shows no undelivered notice when every answer reached the lead', () => {
    const view = renderSheet()

    expect(view.queryByTestId('game-inbox-undelivered')).toBeNull()
  })

  it('counts For you and Waiting on their tabs, and opens on For you', () => {
    const view = renderSheet()

    expect(view.getByRole('tab', { name: /For you/ }).getAttribute('data-state')).toBe('active')
    expect(view.getByRole('tab', { name: /Waiting/ }).textContent).toContain('1')
    expect(view.getByText('No questions are waiting for you.')).toBeTruthy()
    expect(view.getByTestId('team-panel-inbox')).toBeTruthy()
  })

  // V28's compact row (ORCA-1095): ticket, age and the question, no kind label or answerer line.
  it('lists under Waiting what the lead has not answered, with its ticket and age', () => {
    const view = renderSheet()
    tab(view, /Waiting/)

    const row = view.getByTestId('team-inbox-waiting-q1')
    expect(within(row).getByText('ORCA-12')).toBeTruthy()
    expect(within(row).getByText('Which port?')).toBeTruthy()
    expect(row.textContent).toMatch(/1 h/)
  })

  // ORCA-1482: a reply would be refused or reach nobody, so a stuck row offers Dismiss, never Answer.
  it('dismisses a stuck wait only after a second Dismiss with a note', async () => {
    const onDismiss = vi.fn(async () => {})
    const stuck = {
      ...THREADS,
      waiting: [
        {
          id: 'e1',
          ticket: 'ORCA-12',
          kind: 'escalation' as const,
          subject: 'Blocked: CI',
          body: 'CI is red on main.',
          at: AN_HOUR_AGO,
          answerer: 'lead',
          stuck: 'legacy_run' as const
        }
      ]
    }
    const view = renderSheet(undefined, [], stuck, onDismiss)
    tab(view, /Waiting/)
    const row = view.getByTestId('team-inbox-waiting-e1')
    expect(within(row).queryByRole('button', { name: 'Answer' })).toBeNull()
    expect(row.textContent).toContain('No reply can reach it: it is in an old Run.')

    act(() => fireEvent.click(within(row).getByRole('button', { name: 'Dismiss' })))
    expect(onDismiss).not.toHaveBeenCalled()
    const confirm = within(row).getByRole('button', { name: 'Dismiss' })
    expect(confirm.hasAttribute('disabled')).toBe(true)
    act(() => {
      fireEvent.change(within(row).getByRole('textbox', { name: 'Why you dismiss it' }), {
        target: { value: 'Recorded on ORCA-12' }
      })
    })
    act(() => fireEvent.click(confirm))

    await waitFor(() =>
      expect(onDismiss).toHaveBeenCalledWith({ id: 'e1', note: 'Recorded on ORCA-12' })
    )
  })

  it('shows the team in one Thread: work started as a quiet line, the report with its failure', () => {
    const view = renderSheet()
    tab(view, /Thread/)

    const posts = view.getAllByTestId(/^game-team-post-/)
    expect(posts.map((one) => one.getAttribute('data-team-post-kind'))).toEqual([
      'started',
      'report'
    ])
    expect(posts[0]!.textContent).toMatch(/Lead started ORCA-12/)
    expect(within(posts[1]!).getByText('Report')).toBeTruthy()
    expect(within(posts[1]!).getByRole('alert').textContent).toMatch(/Rejected: summary is empty/)
  })

  it('drops a title that only names the kind, so a question reads as its badge and its text', () => {
    const ask = {
      id: 'k1',
      at: AN_HOUR_AGO,
      from: 'ORCA-14',
      to: 'lead',
      kind: 'question',
      subject: 'Question',
      body: 'Which port?',
      failure: null
    }
    const view = renderSheet(
      undefined,
      [],
      withTeam({
        ...MAIL,
        threads: [{ ticket: 'ORCA-14', last: AN_HOUR_AGO, waiting: 0, messages: [ask] }]
      })
    )
    tab(view, /Thread/)
    const post = view.getByTestId('game-team-post-k1')

    // Why one: the badge says Question; no title line repeats it.
    expect(within(post).getAllByText(/^Question$/)).toHaveLength(1)
    expect(within(post).getByText('Which port?')).toBeTruthy()
  })

  it("answers a member's waiting question in place, through the lead's run", async () => {
    const onReply = vi.fn(async (_reply: GameMemberReply) => {})
    const gate = {
      id: 'g1',
      at: AN_HOUR_AGO,
      from: 'ORCA-14',
      to: 'lead',
      kind: 'decision_gate',
      subject: 'Ship now?',
      body: 'Ship in lab.111?',
      failure: null
    }
    const view = renderSheet(
      onReply,
      [],
      withTeam({
        ...MAIL,
        threads: [{ ticket: 'ORCA-14', last: AN_HOUR_AGO, waiting: 1, messages: [gate] }],
        waiting: [{ ...MAIL.waiting[0]!, id: 'g1', ticket: 'ORCA-14', kind: 'decision_gate' }]
      })
    )
    tab(view, /Thread/)

    const post = view.getByTestId('game-team-post-g1')
    act(() => fireEvent.click(within(post).getByRole('button', { name: 'Answer' })))
    fireEvent.change(within(post).getByRole('textbox'), { target: { value: 'Wait for lab.112' } })
    act(() => fireEvent.click(within(post).getByRole('button', { name: 'Send' })))

    await waitFor(() =>
      expect(onReply).toHaveBeenCalledWith({
        id: 'g1',
        text: 'Wait for lab.112',
        ticket: 'ORCA-14'
      })
    )
  })

  it("shows each author's name from the team, and a name-only post when the team is unknown", () => {
    const view = renderSheet(undefined, [], THREADS, undefined, {
      lead: { role: 'lead', key: 'lead', characterKey: null, name: 'Alfred' },
      byTicket: new Map([
        ['ORCA-12', { role: 'member', key: 'p1', characterKey: null, name: 'Sabio' }]
      ])
    })
    tab(view, /Thread/)

    expect(
      within(view.getByTestId('game-team-post-m1')).getByText(/Alfred started ORCA-12/)
    ).toBeTruthy()
    expect(within(view.getByTestId('game-team-post-m2')).getByText('Sabio')).toBeTruthy()
  })

  it("shows the person's own GitHub avatar on their posts, and the icon when there is none or it fails", () => {
    const owner = {
      id: 'mine',
      at: AN_HOUR_AGO,
      author: { kind: 'owner' as const },
      ticket: null,
      kind: 'note' as const,
      subject: '',
      body: 'Pause the arcade.',
      waiting: false,
      replyTo: null,
      failure: null,
      prs: []
    }
    const withPosts = { ...THREADS, team: { fromThreads: false, posts: [owner] } }
    const view = renderSheet(undefined, [], withPosts, undefined, {
      lead: null,
      byTicket: new Map(),
      ownerAvatarUrl: 'https://avatars.githubusercontent.com/u/1?v=4'
    })
    tab(view, /Thread/)
    const post = view.getByTestId('game-team-post-mine')
    const avatar = post.querySelector('img[data-team-owner-avatar]')

    expect(avatar?.getAttribute('src')).toBe('https://avatars.githubusercontent.com/u/1?v=4')
    act(() => fireEvent.error(avatar!))
    expect(post.querySelector('img[data-team-owner-avatar]')).toBeNull()
    expect(post.querySelector('svg')).not.toBeNull()
    cleanup()

    const plain = renderSheet(undefined, [], withPosts)
    tab(plain, /Thread/)
    expect(plain.getByTestId('game-team-post-mine').querySelector('img')).toBeNull()
  })

  it('writes to the whole team from the Thread, and says why when the host refused it', async () => {
    const onPost = vi
      .fn(async (_post: { text: string; ticket?: string }) => {})
      .mockRejectedValueOnce(
        new Error("This host's Orca cannot take messages to the team yet; update it.")
      )
    const view = renderSheet(undefined, [], THREADS, undefined, undefined, onPost)
    tab(view, /Thread/)
    // ORCA-1754: the composer writes to the team (the lead) unless a member is named.
    const box = view.getByRole('textbox', { name: 'Your message to the team' })
    expect(box.getAttribute('placeholder')).toBe('Message the team, or @name a member')
    expect(view.container.querySelector('[data-team-composer-to="team"]')).not.toBeNull()

    fireEvent.change(box, { target: { value: 'Pause ORCA-12 until the release.' } })
    act(() => fireEvent.click(view.getByRole('button', { name: 'Send' })))
    expect(
      await view.findByText("This host's Orca cannot take messages to the team yet; update it.")
    ).toHaveProperty('role', 'alert')
    expect((box as HTMLInputElement).value).toBe('Pause ORCA-12 until the release.')

    act(() => fireEvent.click(view.getByRole('button', { name: 'Send' })))
    await waitFor(() => expect((box as HTMLInputElement).value).toBe(''))
    expect(onPost).toHaveBeenLastCalledWith({ text: 'Pause ORCA-12 until the release.' })
  })

  it("shows a ready post's PR as a card with its repo and size, linked to it, and drops the ref the card names", () => {
    const url = 'https://github.com/o/r/pull/41'
    const view = renderSheet(
      undefined,
      [],
      {
        ...THREADS,
        team: {
          fromThreads: false,
          posts: [
            {
              id: 'r1',
              at: AN_HOUR_AGO,
              author: { kind: 'member', ticket: 'ORCA-12' },
              ticket: 'ORCA-12',
              kind: 'ready',
              subject: 'PR #41 ready',
              body: 'Ready for review',
              waiting: false,
              replyTo: null,
              failure: null,
              prs: [url, 'notes.md']
            }
          ]
        }
      },
      undefined,
      {
        lead: null,
        byTicket: new Map(),
        prByTicket: new Map([
          [
            'ORCA-12',
            {
              label: '#41',
              number: 41,
              title: 'The Thread shows PR cards',
              url,
              status: 'done',
              reason: 'ready',
              memberKey: 'p12',
              diff: { additions: 12, deletions: 3, files: 4 },
              repo: 'o/r'
            }
          ]
        ])
      }
    )
    tab(view, /Thread/)
    const post = view.getByTestId('game-team-post-r1')
    const card = within(post).getByRole('link')

    expect(card.getAttribute('href')).toBe(url)
    expect(card.textContent).toContain('#41')
    expect(card.textContent).toContain('The Thread shows PR cards')
    expect(card.textContent).toContain('Ready')
    expect(card.textContent).toContain('o/r')
    expect(card.textContent).toContain('+12')
    expect(card.textContent).toContain('−3')
    expect(card.textContent).toContain('4 files')
    expect(within(post).queryByText(url)).toBeNull()
    expect(within(post).getByText('notes.md')).toBeTruthy()
  })

  it("shows the lead's relay of the person's words as one line naming who got them", () => {
    const view = renderSheet(undefined, [], {
      ...THREADS,
      team: {
        fromThreads: false,
        posts: [
          {
            id: 'relay1',
            at: AN_HOUR_AGO,
            author: { kind: 'lead' },
            ticket: 'ORCA-12',
            kind: 'note',
            subject: '',
            body: '',
            waiting: false,
            replyTo: null,
            failure: null,
            prs: [],
            relayTo: ['ORCA-12', 'ORCA-14']
          }
        ]
      }
    })
    tab(view, /Thread/)
    const relay = view.getByTestId('game-team-post-relay1')

    expect(relay.getAttribute('data-team-post-relay')).toBe('ORCA-12 ORCA-14')
    expect(relay.textContent).toContain('Passed your message to ORCA-12, ORCA-14')
  })

  it("shows a lesson Orca kept as a memory chip on the member's line, with how often it was seen", () => {
    const view = renderSheet(undefined, [], {
      ...THREADS,
      team: {
        fromThreads: false,
        posts: [
          {
            id: 'lesson:achievement:merged',
            at: AN_HOUR_AGO,
            author: { kind: 'member', ticket: 'ORCA-12' },
            ticket: 'ORCA-12',
            kind: 'memory',
            subject: '',
            body: 'Merged: PR #41 merged',
            waiting: false,
            replyTo: null,
            failure: null,
            prs: [],
            lesson: { kind: 'achievement', count: 3 }
          }
        ]
      }
    })
    tab(view, /Thread/)
    const chip = view.getByTestId('game-team-post-lesson:achievement:merged')

    expect(chip.getAttribute('data-team-post-kind')).toBe('memory')
    expect(chip.tagName).not.toBe('ARTICLE')
    expect(chip.textContent).toContain('ORCA-12')
    expect(chip.textContent).toContain('Saved to memory')
    expect(within(chip).getByTitle('Merged: PR #41 merged')).toBeTruthy()
    expect(chip.textContent).toContain('seen 3 times')
  })

  it('audits under Answered what the lead answered and when', () => {
    const view = renderSheet()
    tab(view, /Answered/)

    const row = view.getByTestId('team-inbox-answered-q0')
    expect(within(row).getByText('Rebase onto main?')).toBeTruthy()
    // Why your words only: once you override the lead, your answer is the one that stands.
    expect(within(row).getByText('You answered: No, merge first.')).toBeTruthy()
    expect(row.textContent).toMatch(/1 h/)
  })

  it('answers a waiting member for the person, and shows why a reply failed', async () => {
    const onReply = vi.fn(async (reply: GameMemberReply) => {
      if (reply.text === 'late') {
        throw new Error('Its member is gone, so the reply was not sent.')
      }
    })
    const view = renderSheet(onReply)
    tab(view, /Waiting/)
    const row = view.getByTestId('team-inbox-waiting-q1')
    act(() => fireEvent.click(within(row).getByRole('button', { name: 'Answer' })))
    const box = within(row).getByRole('textbox', { name: /Your answer to ORCA-12/ })
    expect(box.getAttribute('placeholder')).toBe('Your answer')

    act(() => fireEvent.change(box, { target: { value: '8080' } }))
    act(() => fireEvent.submit(box))
    await waitFor(() =>
      expect(onReply).toHaveBeenCalledWith({ id: 'q1', text: '8080', ticket: 'ORCA-12' })
    )

    act(() => fireEvent.change(box, { target: { value: 'late' } }))
    act(() => fireEvent.submit(box))
    expect((await within(row).findByRole('alert')).textContent).toMatch(/member is gone/)
  })

  it("overrides the lead's answer from Answered", async () => {
    const onReply = vi.fn(async () => {})
    const view = renderSheet(onReply)
    tab(view, /Answered/)
    const row = view.getByTestId('team-inbox-answered-q0')

    expect(within(row).queryByRole('textbox')).toBeNull()
    act(() => fireEvent.click(within(row).getByRole('button', { name: /Override/ })))
    const box = within(row).getByRole('textbox', { name: /Your answer to ORCA-14/ })
    act(() => fireEvent.change(box, { target: { value: 'No, merge first.' } }))
    act(() => fireEvent.submit(box))

    await waitFor(() =>
      expect(onReply).toHaveBeenCalledWith({
        id: 'q0',
        text: 'No, merge first.',
        ticket: 'ORCA-14'
      })
    )
  })
})
