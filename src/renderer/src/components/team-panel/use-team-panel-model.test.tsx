// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { TeamMemberCard, TeamPanelGameModel } from '../../../../shared/team-panel-model-types'
import { useGameInboxAppState } from '@/components/game-inbox/game-inbox-app-state'
import type { TeamPanelModelSource } from './use-team-panel-model'
import { signalGameOwnerQuestionsChanged } from '@/components/game-inbox/game-owner-questions-signal'
import { signalGameAdvisorChanged } from './game-advisor-signal'
import { signalGameFleetChanged } from './game-fleet-change-signal'
import { toRuntimeExecutionHostId } from '../../../../shared/execution-host'
import { agentStatusesFrom } from '../../store/slices/agent-statuses-by-pane-key'

const subscribe = vi.fn(() => () => {})
const refresh = vi.fn()
let publish: (source: TeamPanelModelSource, scope?: unknown) => void = () => {}
type ReadState = (target: unknown, caller: unknown, options: { fresh: boolean }) => Promise<unknown>
let readState: ReadState = async () => null
vi.mock('./team-panel-model-poll', () => ({
  createTeamPanelModelPoller: (deps: { publish: typeof publish; readState: ReadState }) => {
    publish = deps.publish
    readState = deps.readState
    return { subscribe, refresh }
  }
}))
const readTeamLeadState = vi.fn(async () => ({ config: { mode: 'on' } }))
vi.mock('./team-panel-lead-read', async (actual) => ({
  ...(await actual<Record<string, unknown>>()),
  readTeamLeadState: (...args: unknown[]) => readTeamLeadState(...(args as []))
}))
const baseState = (): Record<string, unknown> => ({
  activeWorkspaceExecutionHostId: null,
  activeWorktreeId: 'wt',
  getKnownWorktreeById: () => ({ repoId: 'repo-1' }),
  repos: [{ id: 'repo-1', displayName: 'orca-oss' }],
  worktreesByRepo: { 'repo-1': [{ id: 'wt' }] },
  runtimeEnvironments: [],
  rightSidebarOpen: true,
  rightSidebarTab: 'team',
  tabsByWorktree: {},
  ptyIdsByTabId: {},
  terminalLayoutsByTabId: {},
  agentStatusByPaneKey: agentStatusesFrom({})
})
let appState = baseState()
vi.mock('@/store', () => ({
  useAppStore: Object.assign(
    (selector: (state: Record<string, unknown>) => unknown) => selector(appState),
    { getState: () => ({}) }
  )
}))

const LEAD = { paneKey: 'tab-lead:leaf-lead', host: { kind: 'local' }, name: 'Run home' }

const solo = {
  kind: 'solo',
  inbox: { kind: 'ready', value: { forYou: 1, waiting: 0, threads: 0, answered: 0 } }
}
vi.mock('./use-team-panel-solo-model', () => ({
  useTeamPanelSoloModel: (active: boolean) => (active ? solo : null)
}))

const { toRemoteRuntimePtyId } = await import('@/runtime/runtime-terminal-stream')
const { useTeamSceneArtHostStore } = await import('../team-scene/team-scene-art-host')
const { useTeamMemberOfTab, useTeamPanelKind, useTeamPanelModel, useTeamReadTarget } =
  await import('./use-team-panel-model')

const roots: ReturnType<typeof createRoot>[] = []
beforeEach(() => {
  Object.defineProperty(window, 'api', { configurable: true, value: { runtime: {} } })
})
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) {
      root.unmount()
    }
  })
  subscribe.mockClear()
  refresh.mockClear()
  appState = baseState()
  useGameInboxAppState.setState({ hosts: [] })
  // Why: the model store is module state; a test's partial model must not reach the next test.
  publish({ section: { kind: 'loading' }, retry: null })
  Reflect.deleteProperty(window, 'api')
})

async function mount(Probe: () => null): Promise<void> {
  const root = createRoot(document.createElement('div'))
  roots.push(root)
  await act(async () => root.render(<Probe />))
}

describe('Team model polling', () => {
  it('hands the scene the host and lead caller game.state was read from, reading it once', async () => {
    const target = { kind: 'environment', environmentId: 'env-1' }
    const caller = { worktreeId: 'wt-lead', terminalHandle: 'h-lead', paneKey: 'tab:leaf' }

    await expect(readState(target, caller, { fresh: true })).resolves.toEqual({
      config: { mode: 'on' }
    })

    expect(readTeamLeadState).toHaveBeenCalledTimes(1)
    expect(readTeamLeadState).toHaveBeenCalledWith(target, caller, { fresh: true })
    expect(useTeamSceneArtHostStore.getState().host).toEqual({
      target,
      caller: { worktreeId: 'wt-lead', terminalHandle: 'h-lead' }
    })
  })

  it('polls only for the open panel', async () => {
    await mount(() => {
      useTeamPanelModel()
      return null
    })

    expect(subscribe).toHaveBeenCalledTimes(1)
  })

  // Why: the activity bar is always mounted; polling game.state for it would run with the panel closed.
  it('reads the last kind for the activity bar without polling', async () => {
    await mount(() => {
      useTeamPanelKind()
      return null
    })

    expect(subscribe).not.toHaveBeenCalled()
  })

  // Why: a failed read says nothing about the team, so it must never read as the user's own sessions.
  it('keeps a failed read on the team view instead of the no-team view', async () => {
    const seen: { section: unknown; kind: unknown } = { section: null, kind: undefined }
    await mount(() => {
      seen.section = useTeamPanelModel().section
      seen.kind = useTeamPanelKind()
      return null
    })

    const section: TeamPanelModelSource['section'] = { kind: 'error', message: 'timeout' }
    await act(async () => publish({ section, retry: () => {} }))

    expect(seen.section).toEqual(section)
    expect(seen.kind).toBeNull()
  })

  it('shows the no-team view when the host has no team to read', async () => {
    const seen: { section: unknown; kind: unknown } = { section: null, kind: undefined }
    await mount(() => {
      seen.section = useTeamPanelModel().section
      seen.kind = useTeamPanelKind()
      return null
    })

    await act(async () => publish({ section: { kind: 'unavailable' }, retry: null }))

    expect(seen.section).toEqual({ kind: 'ready', value: solo })
    expect(seen.kind).toBe('solo')
  })
})

const LEAF = '7f3c1e2a-4b5d-4c6e-8f90-a1b2c3d4e5f6'
const card = (name: string, host: TeamMemberCard['host']): TeamMemberCard =>
  ({ name, paneKey: `tab-7:${LEAF}`, host }) as TeamMemberCard

// ORCA-1833 (review C3): a paired host publishes its own sessions as local; Home names them after it.
describe('the host the shown team was read from', () => {
  it("names a paired host's team read, and none for a loading or no-team read", async () => {
    const seen: { target: unknown } = { target: undefined }
    await mount(() => {
      seen.target = useTeamReadTarget()
      return null
    })
    const paired = { kind: 'environment', environmentId: 'env-m1' }
    const scope = { key: 'runtime:env-m1|repo-1', target: paired }
    const value = { kind: 'team', lead: LEAD, members: [] } as unknown as TeamPanelGameModel

    await act(async () => publish({ section: { kind: 'ready', value }, retry: null }, scope))
    expect(seen.target).toEqual(paired)

    await act(async () => publish({ section: { kind: 'loading' }, retry: null }, scope))
    expect(seen.target).toBeNull()

    await act(async () => publish({ section: { kind: 'ready', value }, retry: null }, scope))
    await act(async () => publish({ section: { kind: 'unavailable' }, retry: null }, scope))
    expect(seen.target).toBeNull()
  })
})

describe('useTeamMemberOfTab', () => {
  it("finds the local member whose pane is in the tab, never a paired host's same tab id", async () => {
    const remote = card('Squire', {
      kind: 'remote',
      name: 'mini',
      environmentId: 'e',
      reachable: true
    })
    const local = card('Knight', { kind: 'local' })
    publish({
      section: {
        kind: 'ready',
        value: {
          kind: 'team',
          lead: LEAD,
          members: [remote, local]
        } as unknown as TeamPanelGameModel
      },
      retry: null
    })
    const seen: (string | null)[] = []

    await mount(() => {
      seen.push(
        useTeamMemberOfTab('tab-7')?.name ?? null,
        useTeamMemberOfTab('tab-8')?.name ?? null
      )
      return null
    })

    expect(seen.slice(-2)).toEqual(['Knight', null])
    expect(subscribe).not.toHaveBeenCalled()
  })
})

describe('a paired host member', () => {
  const squire = {
    name: 'Squire',
    paneKey: `host-tab:${LEAF}`,
    terminalHandle: 'term_squire',
    worktreeId: 'host-wt',
    host: { kind: 'remote', name: 'mini', environmentId: 'env-mini', reachable: true }
  } as TeamMemberCard
  const teamOf = (members: TeamMemberCard[]): TeamPanelModelSource => ({
    section: {
      kind: 'ready',
      value: { kind: 'team', lead: LEAD, members } as unknown as TeamPanelGameModel
    },
    retry: null
  })

  it('heads the tab that mirrors its terminal, under another tab id than the host gave', async () => {
    appState = {
      ...baseState(),
      tabsByWorktree: { 'host-wt': [{ id: 'local-tab' }] },
      terminalLayoutsByTabId: {
        'local-tab': { ptyIdsByLeafId: { leaf: toRemoteRuntimePtyId('term_squire', 'env-mini') } }
      }
    }
    publish(teamOf([squire]))
    const seen: (string | null)[] = []

    await mount(() => {
      seen.push(useTeamMemberOfTab('local-tab')?.name ?? null)
      return null
    })

    expect(seen.at(-1)).toBe('Squire')
  })

  // Why: opening it activates the host's worktree, which is another project to the panel.
  it("keeps reading the lead's team while the member's worktree on its host is active", async () => {
    await mount(() => {
      useTeamPanelModel()
      return null
    })
    const leadScope = (subscribe.mock.calls.at(-1) as unknown as [{ key: string }])[0]
    publish(teamOf([squire]), leadScope)
    appState = {
      ...baseState(),
      activeWorktreeId: 'host-wt',
      activeWorkspaceExecutionHostId: 'runtime:env-mini',
      getKnownWorktreeById: () => ({ repoId: 'host-repo' }),
      repos: [{ id: 'host-repo', displayName: 'orca-oss' }]
    }

    await mount(() => {
      useTeamPanelModel()
      return null
    })

    const scopes = subscribe.mock.calls.map((call) => (call as unknown as [{ key: string }])[0].key)
    expect(scopes.at(-1)).toBe(leadScope.key)
  })
})

describe('Team model Inbox count', () => {
  // ORCA-1169: the tab count is this project's alone; other projects wait under their own heading.
  it("leaves other projects' open questions out of the Inbox For you count", async () => {
    useGameInboxAppState.setState({
      hosts: [
        {
          environmentId: 'env-imac',
          status: 'ok',
          projects: [
            {
              repoId: 'repo-web',
              repoName: 'Ab2Web',
              worktreeId: 'wt-web',
              questions: [
                {
                  id: 'q-web',
                  ticket: 'WEB-212',
                  question: 'Ship the price change today?',
                  options: [],
                  context: null,
                  askedAt: '2026-11-06T10:00:00.000Z',
                  answer: null
                }
              ]
            }
          ]
        }
      ]
    })
    let seen: TeamPanelModelSource | null = null
    await mount(() => {
      seen = useTeamPanelModel()
      return null
    })
    const model = {
      kind: 'team',
      lead: LEAD,
      members: [],
      inbox: { kind: 'ready', value: { forYou: 1, waiting: 0, threads: 2, answered: 0 } }
    } as unknown as TeamPanelGameModel
    await act(async () => publish({ section: { kind: 'ready', value: model }, retry: null }))

    const section = (seen as TeamPanelModelSource | null)?.section
    expect(section?.kind === 'ready' ? section.value.inbox : null).toEqual({
      kind: 'ready',
      value: { forYou: 1, waiting: 0, threads: 2, answered: 0 }
    })
  })
})

describe("Team model Inbox count with the lead's own question (ORCA-1129 D4)", () => {
  // Why: game.state carries no AskUserQuestion, so Para ti read 0 while the lead waited on you.
  it("counts the lead's live AskUserQuestion in For you", async () => {
    appState = {
      ...baseState(),
      agentStatusByPaneKey: agentStatusesFrom({
        'tab-lead:leaf-lead': {
          state: 'waiting',
          paneKey: 'tab-lead:leaf-lead',
          toolName: 'AskUserQuestion',
          interactivePrompt: JSON.stringify({
            questions: [{ question: 'Merge #923 now?', options: [{ label: 'Now' }] }]
          })
        }
      })
    }
    let seen: TeamPanelModelSource | null = null
    await mount(() => {
      seen = useTeamPanelModel()
      return null
    })
    const model = {
      kind: 'team',
      projectName: 'orca-oss',
      lead: { paneKey: 'tab-lead:leaf-lead', host: { kind: 'local' }, name: 'Run home' },
      members: [],
      inbox: { kind: 'ready', value: { forYou: 0, waiting: 0, threads: 0, answered: 0 } }
    } as unknown as TeamPanelGameModel
    await act(async () => publish({ section: { kind: 'ready', value: model }, retry: null }))

    const section = (seen as TeamPanelModelSource | null)?.section
    expect(section?.kind === 'ready' ? section.value.inbox : null).toEqual({
      kind: 'ready',
      value: { forYou: 1, waiting: 0, threads: 0, answered: 0 }
    })
  })
})

describe("Team model Inbox count with a member's own question (ORCA-1141 N1)", () => {
  it("counts a member's live AskUserQuestion in For you, beside the lead's", async () => {
    const asking = (paneKey: string) => ({
      state: 'waiting',
      paneKey,
      toolName: 'AskUserQuestion',
      interactivePrompt: JSON.stringify({
        questions: [{ question: 'Rebase now?', options: [{ label: 'Yes' }] }]
      })
    })
    appState = {
      ...baseState(),
      agentStatusByPaneKey: agentStatusesFrom({
        'tab-lead:leaf-lead': asking('tab-lead:leaf-lead'),
        'tab-m:leaf-m': asking('tab-m:leaf-m')
      })
    }
    let seen: TeamPanelModelSource | null = null
    await mount(() => {
      seen = useTeamPanelModel()
      return null
    })
    const model = {
      kind: 'team',
      projectName: 'orca-oss',
      lead: LEAD,
      members: [{ paneKey: 'tab-m:leaf-m', host: { kind: 'local' }, name: 'Peach' }],
      inbox: { kind: 'ready', value: { forYou: 0, waiting: 0, threads: 0, answered: 0 } }
    } as unknown as TeamPanelGameModel
    await act(async () => publish({ section: { kind: 'ready', value: model }, retry: null }))

    const section = (seen as TeamPanelModelSource | null)?.section
    expect(section?.kind === 'ready' ? section.value.inbox : null).toEqual({
      kind: 'ready',
      value: { forYou: 2, waiting: 0, threads: 0, answered: 0 }
    })
  })
})

describe('Team model Inbox count with no team', () => {
  // Why: the no-team model reads agent status alone, and the Sheet counted the project's questions.
  it("adds this project's own open questions to the agents that ask, never another project's", async () => {
    appState = { ...baseState(), activeWorktreeId: 'repo-1::/wt' }
    useGameInboxAppState.setState({
      hosts: [
        {
          environmentId: null,
          status: 'ok',
          projects: [
            {
              repoId: 'repo-1',
              repoName: 'orca-oss',
              worktreeId: 'repo-1::/wt',
              questions: [
                {
                  id: 'q-own',
                  ticket: 'ORCA-940',
                  question: 'Ship the arcade in lab.111?',
                  options: [],
                  context: null,
                  askedAt: '2026-11-06T10:00:00.000Z',
                  answer: null
                }
              ]
            },
            {
              repoId: 'repo-wa',
              repoName: 'orca-wa-inbox',
              worktreeId: 'repo-wa::/wt',
              questions: [
                {
                  id: 'q-wa',
                  ticket: 'WAINBOX-79',
                  question: 'Retry the webhook?',
                  options: [],
                  context: null,
                  askedAt: '2026-11-06T10:00:00.000Z',
                  answer: null
                }
              ]
            }
          ]
        }
      ]
    })
    let seen: TeamPanelModelSource | null = null
    await mount(() => {
      seen = useTeamPanelModel()
      return null
    })
    await act(async () => publish({ section: { kind: 'unavailable' }, retry: null }))

    const section = (seen as TeamPanelModelSource | null)?.section
    expect(section?.kind === 'ready' ? section.value.inbox : null).toEqual({
      kind: 'ready',
      value: { forYou: 2, waiting: 0, threads: 0, answered: 0 }
    })
  })
})

describe('Team model refresh', () => {
  // Why: an answer changes the Inbox count now; the 20 s poll alone left the badge stale.
  it('re-reads when an owner question changes on this computer or a paired host', async () => {
    let pushed: (() => void) | null = null
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        runtime: {
          onGameOwnerQuestionsChanged: (callback: () => void) => {
            pushed = callback
            return () => {
              pushed = null
            }
          }
        }
      }
    })
    await mount(() => {
      useTeamPanelModel()
      return null
    })

    ;(pushed as (() => void) | null)?.()
    act(() => signalGameOwnerQuestionsChanged())

    expect(refresh).toHaveBeenCalledTimes(2)
  })

  // Why: the scene's advisor bubble fades in 6 s; a 20 s read showed a new Jev line late (ORCA-1120).
  it('re-reads when a Jev report changes on this computer or a paired host', async () => {
    let pushed: (() => void) | null = null
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        runtime: {
          onGameAdvisorChanged: (callback: () => void) => {
            pushed = callback
            return () => {
              pushed = null
            }
          }
        }
      }
    })
    await mount(() => {
      useTeamPanelModel()
      return null
    })

    ;(pushed as (() => void) | null)?.()
    act(() => signalGameAdvisorChanged())
    expect(refresh).toHaveBeenCalledTimes(2)

    await act(async () => roots.splice(0).forEach((root) => root.unmount()))
    act(() => signalGameAdvisorChanged())
    expect(pushed).toBeNull()
    expect(refresh).toHaveBeenCalledTimes(2)
  })
})

describe('Team model fleet changes (ORCA-1441)', () => {
  const stubLocalFleetEvent = (): { push: () => void; subscribed: () => boolean } => {
    let pushed: (() => void) | null = null
    Object.defineProperty(window, 'api', {
      configurable: true,
      value: {
        runtime: {
          onGameFleetChanged: (callback: () => void) => {
            pushed = callback
            return () => {
              pushed = null
            }
          }
        }
      }
    })
    return { push: () => act(() => pushed?.()), subscribed: () => pushed !== null }
  }
  afterEach(() => {
    vi.useRealTimers()
  })

  // Why: members launched right after a lead start showed up to 20 s late in the open panel.
  it("re-reads the open panel on this computer's fleet change, at most once per 2 s", async () => {
    vi.useFakeTimers()
    const fleet = stubLocalFleetEvent()
    await mount(() => {
      useTeamPanelModel()
      return null
    })

    fleet.push()
    expect(refresh).toHaveBeenCalledTimes(1)
    fleet.push()
    fleet.push()
    expect(refresh).toHaveBeenCalledTimes(1)
    await act(async () => vi.advanceTimersByTime(2_000))
    expect(refresh).toHaveBeenCalledTimes(2)
    act(() => signalGameFleetChanged('env-1'))
    await act(async () => vi.advanceTimersByTime(2_000))
    expect(refresh).toHaveBeenCalledTimes(2)

    await act(async () => roots.splice(0).forEach((root) => root.unmount()))
    expect(fleet.subscribed()).toBe(false)
  })

  it("re-reads a paired host's panel on that host's fleet change only", async () => {
    const fleet = stubLocalFleetEvent()
    appState = { ...baseState(), activeWorkspaceExecutionHostId: toRuntimeExecutionHostId('env-1') }
    await mount(() => {
      useTeamPanelModel()
      return null
    })

    expect(fleet.subscribed()).toBe(false)
    act(() => signalGameFleetChanged('env-2'))
    expect(refresh).not.toHaveBeenCalled()
    act(() => signalGameFleetChanged('env-1'))
    expect(refresh).toHaveBeenCalledTimes(1)
  })

  // Why: the sidebar's rows alone keep the 20 s poll; only an open panel reads on each change.
  it("leaves the sidebar's background run on its poll", async () => {
    const fleet = stubLocalFleetEvent()
    await mount(() => {
      useTeamPanelModel({ background: true })
      return null
    })

    expect(fleet.subscribed()).toBe(false)
    act(() => signalGameFleetChanged('env-1'))
    expect(refresh).not.toHaveBeenCalled()
  })
})
