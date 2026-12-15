// @vitest-environment happy-dom

import { cleanup, render, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GameTeamPost } from '../../../../shared/orchestrator-game-team-thread'
import { i18n } from '@/i18n/i18n'
import { TeamScenePainterContext } from '@/components/team-scene/team-scene-painter-context'
import type { TeamScenePainter } from '@/components/team-scene/team-scene-painter'
import { GameTeamThreadView, type GameTeamThreadPeople } from './GameTeamThreadView'

vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 80,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({ index, key: index, start: index * 80 })),
    measureElement: vi.fn(),
    scrollToIndex: vi.fn()
  })
}))

afterEach(async () => {
  cleanup()
  await i18n.changeLanguage('en')
})

const AN_HOUR_AGO = new Date(Date.now() - 60 * 60 * 1000).toISOString()

const post = (over: Partial<GameTeamPost> & Pick<GameTeamPost, 'id' | 'author'>): GameTeamPost => ({
  at: AN_HOUR_AGO,
  ticket: null,
  kind: 'note',
  subject: '',
  body: '',
  waiting: false,
  replyTo: null,
  failure: null,
  prs: [],
  ...over
})

const PEOPLE: GameTeamThreadPeople = {
  lead: { role: 'lead', key: 'lead', characterKey: 'fox', name: 'Alfred' },
  byTicket: new Map()
}

// Why a painter: without one TeamCardFace draws the fallback icon, so the face could not be told apart.
const painter = { portrait: vi.fn() } as unknown as TeamScenePainter

function renderThread(posts: GameTeamPost[], people: GameTeamThreadPeople = PEOPLE) {
  return render(
    <TeamScenePainterContext.Provider value={painter}>
      <GameTeamThreadView
        posts={posts}
        people={people}
        fromThreads={false}
        onReply={async () => {}}
      />
    </TeamScenePainterContext.Provider>
  )
}

const OWNER_POST = post({ id: 'o1', author: { kind: 'owner' }, body: 'Pause the arcade' })
// What a host on an older build sends: the reply's sender as its raw terminal handle.
const RAW_REPLY = post({
  id: 'r1',
  author: { kind: 'other', label: 'term_32692a4a-acc6-4f6c-92bb-72d7dd99713b' },
  subject: 'Re: Owner in the Team thread: Pause the arcade',
  body: 'Paused until the release.'
})
const LEAD_REPLY = post({
  id: 'r2',
  author: { kind: 'lead' },
  subject: 'Re: Owner in the Team thread: Pause the arcade',
  body: 'Done.',
  replyTo: 'o1'
})

describe('GameTeamThreadView (ORCA-1742)', () => {
  it("shows a lead's reply from a terminal handle as the lead's name and face, never the handle", () => {
    const view = renderThread([OWNER_POST, RAW_REPLY])
    const reply = view.getByTestId('game-team-post-r1')

    expect(within(reply).getByText('Alfred')).toBeTruthy()
    expect(reply.querySelector('canvas[data-team-face]')).not.toBeNull()
    expect(reply.textContent).not.toContain('term_')
  })

  it('falls back to the role Lead with its face when the lead has no name of its own', () => {
    const view = renderThread([RAW_REPLY], {
      lead: { role: 'lead', key: 'lead', characterKey: 'fox', name: '' },
      byTicket: new Map()
    })
    const reply = view.getByTestId('game-team-post-r1')

    expect(within(reply).getByText('Lead')).toBeTruthy()
    expect(reply.querySelector('canvas[data-team-face]')).not.toBeNull()
  })

  it("quotes the person's words on a reply to their post instead of the internal subject, in English and Spanish", async () => {
    const view = renderThread([OWNER_POST, RAW_REPLY, LEAD_REPLY])
    const raw = view.getByTestId('game-team-post-r1')
    expect(raw.textContent).not.toContain('Owner in the Team thread')
    expect(within(raw).getByText('You wrote: “Pause the arcade”')).toBeTruthy()
    // ORCA-1754: a reply sits under the person's post, so it quotes nothing.
    const lead = view.getByTestId('game-team-post-r2')
    expect(lead.hasAttribute('data-team-post-reply')).toBe(true)
    expect(lead.querySelector('[data-team-post-quote]')).toBeNull()
    expect(lead.textContent).not.toContain('Owner in the Team thread')
    cleanup()

    await i18n.changeLanguage('es')
    const es = renderThread([OWNER_POST, RAW_REPLY])
    const reply = es.getByTestId('game-team-post-r1')
    expect(within(reply).getByText('Escribiste: «Pause the arcade»')).toBeTruthy()
    expect(reply.textContent).not.toContain('Owner in the Team thread')
  })
})

describe('GameTeamThreadView as a group chat (ORCA-1754)', () => {
  const people: GameTeamThreadPeople = {
    ...PEOPLE,
    byTicket: new Map([
      ['ORCA-2', { role: 'member', key: 'p2', characterKey: 'owl', name: 'Nibbles' }]
    ])
  }

  it('says which member an @name post reached', () => {
    const view = renderThread(
      [post({ id: 'o1', author: { kind: 'owner' }, body: 'Rebase first', to: ['ORCA-2'] })],
      people
    )
    expect(view.getByTestId('game-team-post-o1').textContent).toContain('to @Nibbles')
  })

  it('answers a waiting question with its options, the recommended one marked, and Other', () => {
    const view = renderThread(
      [
        post({
          id: 'q1',
          author: { kind: 'member', ticket: 'ORCA-2' },
          ticket: 'ORCA-2',
          kind: 'blocked',
          body: 'Which port?',
          waiting: true,
          options: ['3000 (Recommended)', '8080']
        })
      ],
      people
    )
    const question = view.getByTestId('game-team-post-q1')
    expect(
      within(question).getByRole('button', { name: /3000/ }).hasAttribute('data-recommended')
    ).toBe(true)
    expect(within(question).getByRole('button', { name: '8080' })).toBeTruthy()
    expect(within(question).getByRole('button', { name: 'Other' })).toBeTruthy()
  })
})
