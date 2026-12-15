import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { SafeAreaProvider } from 'react-native-safe-area-context'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// Why: lucide's circular ESM re-exports do not load under Vite's runner; icons are not under test.
vi.mock('lucide-react-native', async () => {
  const { createElement: h } = await import('react')
  const Icon = () => h('span')
  return new Proxy(
    {},
    {
      get: (_target, name) => (typeof name === 'string' && name !== 'then' ? Icon : undefined),
      has: (_target, name) => typeof name === 'string' && name !== 'then'
    }
  )
})

// Why: the Mermaid web view does not load under Vite's runner; diagrams are not under test.
vi.mock('../components/pr-sidebar/MermaidDiagram', () => ({ MermaidDiagram: 'MermaidDiagram' }))

import type { GameTeamPost } from '../../../src/shared/orchestrator-game-team-thread'
import type { TeamPrRow } from '../../../src/shared/team-panel-model-types'
import type { TeamDrawerData, TeamLeadView } from './team-drawer-model'
import { button, NOW, safeArea, teamWith, texts } from './team-sheet-render-fixtures'
import { teamThreadWordsOf } from './team-thread-words'
import { teamWorkWordsOf } from './team-work-words'
import { TeamThreadTab } from './TeamThreadTab'
import { TeamThreadComposer } from './TeamThreadComposer'

const AT = new Date(NOW - 5 * 60_000).toISOString()
const PR_URL = 'https://github.com/o/r/pull/41'

const post = (id: string, over: Partial<GameTeamPost>): GameTeamPost => ({
  id,
  at: AT,
  author: { kind: 'member', ticket: 'ORCA-9' },
  ticket: 'ORCA-9',
  kind: 'note',
  subject: '',
  body: '',
  waiting: false,
  replyTo: null,
  failure: null,
  prs: [],
  ...over
})

const POSTS: GameTeamPost[] = [
  post('started', { author: { kind: 'lead' }, kind: 'started' }),
  post('ready', {
    kind: 'ready',
    subject: 'ORCA-9: PR #41 ready',
    body: 'Ready for review.',
    prs: [PR_URL, 'notes.md']
  }),
  post('memory', {
    id: 'lesson:merged',
    kind: 'memory',
    body: 'Merged: PR #41 merged',
    lesson: { kind: 'achievement', count: 3 }
  }),
  post('ask', {
    author: { kind: 'member', ticket: 'ORCA-7' },
    ticket: 'ORCA-7',
    kind: 'question',
    subject: 'Question',
    body: 'Which port?',
    waiting: true
  }),
  post('mine', { author: { kind: 'owner' }, ticket: null, body: 'Pause the arcade.' })
]

const ROW: TeamPrRow = {
  label: '#41',
  number: 41,
  title: 'The Team thread shows PR cards',
  url: PR_URL,
  status: 'done',
  reason: 'ready',
  memberKey: 'c',
  diff: { additions: 12, deletions: 3, files: 4 },
  repo: 'o/r'
}

function threadTeam(posts: GameTeamPost[], over: Partial<TeamDrawerData> = {}) {
  const team = teamWith(over)
  const base = team.view!
  const view: TeamLeadView = {
    ...base,
    work: {
      ...base.work,
      prs: { kind: 'ready', value: { rows: [ROW], total: 1, listUrl: null, listAction: null } }
    }
  }
  const inbox: TeamDrawerData['inbox'] = {
    kind: 'ready',
    threads: { threads: [], waiting: [], answered: [] },
    team: { posts, fromThreads: false }
  }
  return { team: { ...team, inbox }, view }
}

const typeInto = (label: string, value: string): void => {
  const input = button(label) as HTMLTextAreaElement
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set
  act(() => {
    setter!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('TeamThreadTab (ORCA-1702)', () => {
  let container: HTMLDivElement
  let root: Root
  const onOpenLink = vi.fn()

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
    onOpenLink.mockReset()
  })

  const show = ({ team, view }: ReturnType<typeof threadTeam>) =>
    act(() =>
      root.render(
        <SafeAreaProvider initialMetrics={safeArea}>
          <TeamThreadTab
            team={team}
            view={view}
            now={NOW}
            words={teamThreadWordsOf('en')}
            workWords={teamWorkWordsOf('en')}
            onOpenLink={onOpenLink}
          />
        </SafeAreaProvider>
      )
    )

  it("shows the team's mail as one chat: work started, a ready post with its PR card, a memory chip", () => {
    show(threadTeam(POSTS))
    const shown = texts()

    expect(shown).toContain('Lead started ORCA-9')
    expect(shown).toContain('Juno')
    expect(shown).toContain('Merge ready')
    expect(shown).toContain('PR #41 ready')
    expect(shown).toContain('Saved to memory')
    expect(shown).toContain('Merged: PR #41 merged · seen 3 times')
    expect(shown).toContain('You')
    expect(shown).toContain('Pause the arcade.')
    // The card names the PR, so its link is not repeated as a ref; another ref still shows.
    expect(shown).not.toContain(PR_URL)
    expect(shown).toContain('notes.md')
    act(() => button('#41 The Team thread shows PR cards, Ready').click())
    expect(onOpenLink).toHaveBeenCalledWith(PR_URL)
    expect(container.textContent).toContain('+12')
    expect(container.textContent).toContain('4 files')
  })

  it("answers a member's waiting question in place, through the lead's run", async () => {
    const reply = vi.fn(async () => {})
    show(threadTeam(POSTS, { reply }))

    typeInto('Your answer to ORCA-7', ' 8080 ')
    await act(async () => {
      button('Send answer').click()
      await Promise.resolve()
    })

    expect(reply).toHaveBeenCalledWith({ id: 'ask', text: '8080', ticket: 'ORCA-7' })
  })

  it('says where to answer when the host cannot take an answer from the phone', () => {
    show(threadTeam(POSTS, { reply: null }))

    expect(texts()).toContain('Update Orca on this computer to answer here.')
    expect(document.body.querySelector('[aria-label="Your answer to ORCA-7"]')).toBeNull()
  })

  it('draws the newest 60 posts and the earlier ones on a tap', () => {
    const many = Array.from({ length: 70 }, (_, at) =>
      post(`p${at}`, { author: { kind: 'lead' }, body: `Note ${at}` })
    )
    show(threadTeam(many))

    expect(texts()).not.toContain('Note 9')
    expect(texts()).toContain('Note 10')
    act(() => button('Show 10 earlier').click())
    expect(texts()).toContain('Note 0')
  })
})

describe('TeamThreadComposer (ORCA-1702)', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it("writes to the team, and keeps the words with the host's reason when it refuses", async () => {
    const onPost = vi
      .fn<(post: { text: string; to?: string }) => Promise<void>>()
      .mockRejectedValueOnce(new Error('No lead is running for this project'))
      .mockResolvedValueOnce(undefined)
    act(() =>
      root.render(
        <TeamThreadComposer
          words={teamThreadWordsOf('en')}
          bottomInset={0}
          members={[]}
          mentions
          onPost={onPost}
        />
      )
    )

    typeInto('Your message to the team', 'Pause the arcade')
    await act(async () => {
      button('Send to the team').click()
      await Promise.resolve()
    })
    expect(texts()).toContain('No lead is running for this project')
    expect((button('Your message to the team') as HTMLTextAreaElement).value).toBe(
      'Pause the arcade'
    )

    await act(async () => {
      button('Send to the team').click()
      await Promise.resolve()
    })
    expect(onPost).toHaveBeenLastCalledWith({ text: 'Pause the arcade' })
    expect((button('Your message to the team') as HTMLTextAreaElement).value).toBe('')
  })

  // ORCA-1754: like a group chat, @name a member and the words reach that member.
  it('lists the members on @ and sends to the one named', async () => {
    const onPost = vi.fn<(post: { text: string; to?: string }) => Promise<void>>(async () => {})
    act(() =>
      root.render(
        <TeamThreadComposer
          words={teamThreadWordsOf('en')}
          bottomInset={0}
          members={[
            { ticket: 'ORCA-7', name: 'Nibbles' },
            { ticket: 'ORCA-9', name: 'Juno' }
          ]}
          mentions
          onPost={onPost}
        />
      )
    )
    expect(texts()).toContain('To the team: the lead reads it and passes it on')

    typeInto('Your message to the team', '@Nib')
    act(() =>
      (document.body.querySelector('[data-testid="team-mention-ORCA-7"]') as HTMLElement).click()
    )
    expect((button('Your message to the team') as HTMLTextAreaElement).value).toBe('@Nibbles ')
    typeInto('Your message to the team', '@Nibbles rebase first')
    expect(texts()).toContain('To @Nibbles; the lead sees it too')

    await act(async () => {
      button('Send to the team').click()
      await Promise.resolve()
    })
    expect(onPost).toHaveBeenLastCalledWith({ text: '@Nibbles rebase first', to: 'ORCA-7' })
  })
})

describe('TeamThreadTab as a group chat (ORCA-1754)', () => {
  let container: HTMLDivElement
  let root: Root

  beforeEach(() => {
    container = document.createElement('div')
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(() => {
    act(() => root.unmount())
    container.remove()
  })

  it("answers with the asker's options, marks the recommended one, and draws replies under their post", async () => {
    const reply = vi.fn(async () => {})
    const { team, view } = threadTeam(
      [
        post('mine', { author: { kind: 'owner' }, ticket: null, body: 'Daily, please' }),
        post('ask', {
          author: { kind: 'member', ticket: 'ORCA-7' },
          ticket: 'ORCA-7',
          kind: 'blocked',
          body: 'Which port?',
          waiting: true,
          options: ['3000 (Recommended)', '8080']
        }),
        post('answer', {
          author: { kind: 'lead' },
          ticket: null,
          subject: 'Re: Owner in the Team thread: Daily, please',
          body: 'Here it is.',
          replyTo: 'mine'
        })
      ],
      { reply }
    )
    act(() =>
      root.render(
        <SafeAreaProvider initialMetrics={safeArea}>
          <TeamThreadTab
            team={team}
            view={view}
            now={NOW}
            words={teamThreadWordsOf('en')}
            workWords={teamWorkWordsOf('en')}
            onOpenLink={vi.fn()}
          />
        </SafeAreaProvider>
      )
    )

    const ids = [...document.body.querySelectorAll('[data-testid^="team-thread-post-"]')].map(
      (one) => one.getAttribute('data-testid')
    )
    expect(ids).toEqual([
      'team-thread-post-ask',
      'team-thread-post-mine',
      'team-thread-post-answer'
    ])
    expect(texts()).not.toContain('You wrote: “Daily, please”')
    expect(button('Answer 3000, Recommended')).toBeTruthy()
    expect(document.body.querySelector('[aria-label="Your answer to ORCA-7"]')).not.toBeNull()

    await act(async () => {
      button('Answer 3000, Recommended').click()
      await Promise.resolve()
    })
    expect(reply).toHaveBeenCalledWith({ id: 'ask', text: '3000', ticket: 'ORCA-7' })
  })
})
