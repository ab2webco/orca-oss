// @vitest-environment happy-dom

import { act, cleanup, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GameOwnerQuestion } from '../../../../shared/orchestrator-game-owner-questions'
import type { GameWaitingItem } from '../../../../shared/orchestrator-game-inbox-threads'
import type { TeamPanelGameModel } from '../../../../shared/team-panel-model-types'
import type { TeamInboxAgentQuestion } from '@/components/team-panel/team-panel-inbox-agents'

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void }
function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((done) => {
    resolve = done
  })
  return { promise, resolve }
}

type OwnerRead = { questions: GameOwnerQuestion[]; undelivered: GameOwnerQuestion[] }
type ThreadsRead = {
  threads: unknown[]
  waiting: GameWaitingItem[]
  answered: unknown[]
  team: { posts: unknown[]; fromThreads: boolean }
}
let ownerRead = deferred<OwnerRead>()
let threadsRead = deferred<ThreadsRead>()
let agentQuestions: TeamInboxAgentQuestion[] = []

vi.mock('@/components/game-inbox/game-owner-questions-client', () => ({
  readGameOwnerQuestions: () => ownerRead.promise,
  answerGameOwnerQuestion: vi.fn()
}))
vi.mock('@/components/game-inbox/game-inbox-threads-client', () => ({
  readGameInboxThreads: () => threadsRead.promise,
  replyToGameMember: vi.fn(),
  postToGameTeam: vi.fn(),
  settleGameInboxRow: vi.fn()
}))
const SCOPE = { target: { kind: 'local' }, worktreeId: 'wt-lead' }
vi.mock('./use-lead-inbox-scope', () => ({ useLeadInboxScope: () => SCOPE }))
vi.mock('@/components/game-inbox/use-other-game-inbox-groups', () => ({
  useOtherGameInboxGroups: () => []
}))
vi.mock('@/components/team-panel/team-panel-inbox-agents', () => ({
  teamInboxAgentQuestionsOf: () => agentQuestions,
  openTeamInboxAgent: vi.fn()
}))
vi.mock('@/components/team-panel/team-panel-inbox-tab', () => ({
  answerTeamInboxAgentOf: () => () => true
}))
const app = {
  agentStatusByPaneKey: {},
  tabsByWorktree: {},
  ptyIdsByTabId: {},
  terminalLayoutsByTabId: {}
}
vi.mock('@/store', () => ({
  useAppStore: Object.assign((pick: (s: unknown) => unknown) => pick(app), {
    getState: () => app
  })
}))

const { TeamInboxPending, useTeamInboxRead } = await import('./team-inbox-parts')
const { focusFirstLeadQuestion } = await import('./team-inbox-question-focus')

const TEAM = {
  kind: 'team',
  lead: { worktreeId: 'wt-lead' },
  members: [],
  inbox: { kind: 'loading' }
} as unknown as TeamPanelGameModel

function Pending(): React.JSX.Element {
  return <TeamInboxPending team={TEAM} inbox={useTeamInboxRead(TEAM)} />
}

const QUESTION: GameOwnerQuestion = {
  id: 'oq_1',
  ticket: 'ORCA-1700',
  question: 'Merge ORCA-1700 now?',
  options: ['Merge', 'Not yet'],
  askedAt: '2026-12-28T10:00:00.000Z',
  answer: null
} as GameOwnerQuestion

const WAITING: GameWaitingItem = {
  id: 'msg_1',
  ticket: 'ORCA-1701',
  kind: 'question',
  subject: 'Port',
  body: 'Which port?',
  at: '2026-12-28T10:00:00.000Z',
  answerer: 'lead',
  options: ['3000', '8080']
}

const AGENT: TeamInboxAgentQuestion = {
  paneKey: 'tab-m:1',
  terminalHandle: 'term_m',
  worktreeId: 'wt-m',
  host: { kind: 'local' },
  repoName: 'orca',
  worktreeName: 'orca-1702',
  text: 'Run the migration?',
  options: ['Run it', 'Skip'],
  asker: 'ORCA-1702'
} as TeamInboxAgentQuestion

const threads = (waiting: GameWaitingItem[]): ThreadsRead => ({
  threads: waiting.length > 0 ? [{}] : [],
  waiting,
  answered: [],
  team: { posts: [], fromThreads: false }
})

async function settleReads(): Promise<void> {
  await act(async () => {
    for (let i = 0; i < 5; i += 1) {
      await Promise.resolve()
    }
  })
}

function focused(): string | null | undefined {
  return document.activeElement === document.body ? null : document.activeElement?.textContent
}

// ORCA-1828: the real Bandeja, its owner questions and its threads read over IPC that has not answered yet.
describe('Answer Needs You shortcut on the real Bandeja', () => {
  const onNone = vi.fn()
  beforeEach(() => {
    ownerRead = deferred()
    threadsRead = deferred()
    agentQuestions = []
    onNone.mockClear()
    Object.assign(window, { api: { runtime: {} } })
  })
  afterEach(() => {
    window.dispatchEvent(new Event('pointerdown'))
    cleanup()
  })

  it('says nothing needs you only once the owner questions are read, and focuses one that came', async () => {
    render(<Pending />)
    threadsRead.resolve(threads([]))
    await settleReads()
    focusFirstLeadQuestion('wt-lead', onNone)
    await settleReads()
    expect(onNone).not.toHaveBeenCalled()

    ownerRead.resolve({ questions: [QUESTION], undelivered: [] })
    await settleReads()

    expect(focused()).toBe('Merge')
    expect(onNone).not.toHaveBeenCalled()
  })

  it("waits for the threads too, and reaches a member's reply after them", async () => {
    render(<Pending />)
    ownerRead.resolve({ questions: [], undelivered: [] })
    await settleReads()
    focusFirstLeadQuestion('wt-lead', onNone)
    await settleReads()
    expect(onNone).not.toHaveBeenCalled()

    threadsRead.resolve(threads([WAITING]))
    await settleReads()

    expect(focused()).toBe('3000')
    expect(onNone).not.toHaveBeenCalled()
  })

  it('reaches Answer on a reply with no options, and Dismiss on one no reply can reach', async () => {
    ownerRead.resolve({ questions: [], undelivered: [] })
    threadsRead.resolve(threads([{ ...WAITING, options: undefined }]))
    const first = render(<Pending />)
    await settleReads()
    focusFirstLeadQuestion('wt-lead', onNone)
    expect(focused()).toBe('Answer')

    first.unmount()
    threadsRead = deferred()
    threadsRead.resolve(threads([{ ...WAITING, stuck: 'gone_sender' }]))
    render(<Pending />)
    await settleReads()
    focusFirstLeadQuestion('wt-lead', onNone)
    expect(focused()).toBe('Dismiss')
    expect(onNone).not.toHaveBeenCalled()
  })

  it('says nothing needs you once both are read and empty', async () => {
    render(<Pending />)
    ownerRead.resolve({ questions: [], undelivered: [] })
    threadsRead.resolve(threads([]))
    await settleReads()
    focusFirstLeadQuestion('wt-lead', onNone)

    expect(onNone).toHaveBeenCalledTimes(1)
    expect(focused()).toBe(null)
  })

  it("focuses an agent's answer at once, while the owner questions are still read", async () => {
    agentQuestions = [AGENT]
    render(<Pending />)
    focusFirstLeadQuestion('wt-lead', onNone)
    await settleReads()

    expect(focused()).toBe('Run it')
    expect(onNone).not.toHaveBeenCalled()
  })

  it("puts an owner question before a member's reply whose thread was read first", async () => {
    render(<Pending />)
    threadsRead.resolve(threads([WAITING]))
    await settleReads()
    focusFirstLeadQuestion('wt-lead', onNone)
    await settleReads()
    expect(focused()).toBe(null)

    ownerRead.resolve({ questions: [QUESTION], undelivered: [] })
    await settleReads()

    expect(focused()).toBe('Merge')
  })
})
