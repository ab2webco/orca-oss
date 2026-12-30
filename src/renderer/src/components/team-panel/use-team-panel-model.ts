import { onRuntimeGraphFirstPublished } from '@/runtime/runtime-graph-published'
import { i18n } from '@/i18n/i18n'
import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import { useAppStore } from '@/store'
import { gameInboxTargetOf } from '@/components/game-inbox/game-owner-questions-client'
import {
  openQuestionCountOf,
  useOpenGameOwnerQuestionCount,
  useOtherGameInboxGroups
} from '@/components/game-inbox/use-other-game-inbox-groups'
import type {
  TeamMemberCard,
  TeamPanelGameModel,
  TeamPanelModel,
  TeamSection
} from '../../../../shared/team-panel-model-types'
import {
  findTeamLeadCaller,
  readTeamLeadRoster,
  readTeamLeadState,
  readTeamOwnerQuestions,
  readTeamXp,
  unplacedLeadCountOf,
  type TeamLeadCaller,
  type TeamLeadRoster
} from './team-panel-lead-read'
import { teamPanelModelOf } from './team-panel-model-of'
import { isMemberInTab, isRemoteMemberWorktreeActive } from './team-member-tab-match'
import { createTeamPanelModelPoller, type TeamPanelScope } from './team-panel-model-poll'
import { createTeamPanelNoTeamNotes } from './team-panel-no-team-breadcrumb'
import { withAddedInboxQuestions } from './team-panel-inbox-overlay'
import { onGameOwnerQuestionsChanged } from '@/components/game-inbox/game-owner-questions-signal'
import { onGameAdvisorChanged } from './game-advisor-signal'
import { onGameFleetChanged } from './game-fleet-change-signal'
import { createTeamPanelFleetChangeRefresh } from './team-panel-fleet-change-refresh'
import { useTeamPanelSoloModel } from './use-team-panel-solo-model'
import { teamPanelProjectOf } from './team-panel-project'
import { teamInboxAgentQuestionsOf } from './team-panel-inbox-agents'
import { publishTeamSceneArtHost } from '../team-scene/team-scene-art-host'
import { recordRendererCrashBreadcrumb } from '@/lib/crash-breadcrumb-recorder'
import type { RuntimeClientTarget } from '@/runtime/runtime-rpc-client'

export type TeamPanelModelSource = {
  section: TeamSection<TeamPanelModel>
  /** Null when there is nothing to retry. On a ready section: reads keep failing, this is the last team. */
  retry: (() => void) | null
  /** The latest read failed briefly; the section is the last team, shown without an alarm. */
  updating?: boolean
}

// Why 20 s: the same cadence as the mobile Team drawer, which polls the same game.state cache.
const TEAM_REFRESH_MS = 20_000
// Why 2 s: a launch's burst lands within it, and a busy team must not turn the panel into a tight read loop.
const TEAM_FLEET_CHANGE_GAP_MS = 2_000

const useTeamPanelModelStore = create<{
  source: TeamPanelModelSource
  /** The host the source was read from, for reads that must go to the same one. */
  target: RuntimeClientTarget | null
  /** The host the published source came from; `target` moves to a new host before its read lands. */
  sourceTarget: RuntimeClientTarget | null
  /** The scope the panel shows: a held team's while a remote member's worktree is focused. */
  scopeKey: string | null
}>(() => ({
  source: { section: { kind: 'loading' }, retry: null },
  target: null,
  sourceTarget: null,
  scopeKey: null
}))

export const useTeamPanelScopeKey = (): string | null => useTeamPanelModelStore((s) => s.scopeKey)
export const teamPanelScopeKeyNow = (): string | null => useTeamPanelModelStore.getState().scopeKey

/** The shown team's lead, read outside React; null with no team. */
export function teamPanelLeadNow(): { paneKey: string; worktreeId: string | null } | null {
  const { section } = useTeamPanelModelStore.getState().source
  return section.kind === 'ready' && section.value.kind === 'team'
    ? { paneKey: section.value.lead.paneKey, worktreeId: section.value.lead.worktreeId }
    : null
}

const NO_MEMBERS: readonly TeamMemberCard[] = []
const membersOf = (source: TeamPanelModelSource): readonly TeamMemberCard[] =>
  source.section.kind === 'ready' && source.section.value.kind === 'team'
    ? source.section.value.members
    : NO_MEMBERS

// Why outside the store: a project switch publishes loading, and the hold must outlive it.
let lastTeam: { scope: TeamPanelScope; members: readonly TeamMemberCard[] } | null = null

function worktreeIdOfTab(tabId: string): string | null {
  for (const [worktreeId, tabs] of Object.entries(useAppStore.getState().tabsByWorktree)) {
    if (tabs.some((tab) => tab.id === tabId)) {
      return worktreeId
    }
  }
  return null
}

/** The live lead among a project's workspaces, found as the panel finds it; the + menu reuses it (ORCA-717). */
export const teamLeadCallerOf = (
  { leads, restoring }: TeamLeadRoster,
  repoWorktreeIds: ReadonlySet<string>
): TeamLeadCaller | 'restoring' | null =>
  findTeamLeadCaller({
    leads,
    restoring,
    entries: useAppStore.getState().agentStatusByPaneKey,
    worktreeIdOfTab,
    repoWorktreeIds
  })

const poller = createTeamPanelModelPoller(
  {
    readLeads: readTeamLeadRoster,
    findCaller: (roster, scope) => teamLeadCallerOf(roster, scope.worktreeIds),
    // Why: the scene's art and the sidebar's history come from the host game.state is read on (ORCA-1150).
    readState: (target, caller, options) => {
      const { worktreeId, terminalHandle } = caller
      publishTeamSceneArtHost({ target, caller: { worktreeId, terminalHandle } })
      useTeamPanelModelStore.setState({ target })
      return readTeamLeadState(target, caller, options)
    },
    readQuestions: readTeamOwnerQuestions,
    readXp: readTeamXp,
    modelOf: (args) => {
      const isFolder = teamPanelProjectOf(useAppStore.getState(), args.repoId)?.isFolder === true
      // Why the resolved language: the setting can be `system`, and roster names come per language.
      const locale = i18n.language.split('-')[0] ?? 'en'
      return teamPanelModelOf({ ...args, isFolder, locale })
    },
    publish: (source, scope) => {
      const members = membersOf(source)
      if (members !== NO_MEMBERS) {
        lastTeam = { scope, members }
      }
      useTeamPanelModelStore.setState({
        source,
        sourceTarget: scope?.target ?? null,
        scopeKey: scope?.key ?? null
      })
    },
    record: recordRendererCrashBreadcrumb,
    noTeam: createTeamPanelNoTeamNotes({
      record: recordRendererCrashBreadcrumb,
      countUnplaced: ({ leads }) => unplacedLeadCountOf(leads, worktreeIdOfTab)
    })
  },
  TEAM_REFRESH_MS
)

/** Reads the panel again now, after it changed something on the host. */
export const refreshTeamPanelModel = (): void => poller.refresh()

/** Retry now: the host re-reads this project's PRs and queue; settles when that read lands. */
export const refreshTeamPanelModelFresh = (): Promise<void> => poller.refreshFresh()

/**
 * No team means the user's own sessions: no lead, no workspace, or a host with no game.
 * Why not an error: a failed read says nothing about the team, and solo rows would hide the failure.
 */
const hasNoTeam = (section: TeamSection<TeamPanelModel>): boolean => section.kind === 'unavailable'

/**
 * The lead's own game.state for the active project, else the no-team view from agent status.
 * Why one poller: the panel and the sidebar's rows both call this hook.
 * `background`: the caller only keeps the poll going (the sidebar), so a panel opening reads fresh.
 */
export function useTeamPanelModel(options: { background?: boolean } = {}): TeamPanelModelSource {
  const background = options.background === true
  const hostId = useAppStore((s) => s.activeWorkspaceExecutionHostId)
  const repoId = useAppStore((s) =>
    s.activeWorktreeId ? (s.getKnownWorktreeById(s.activeWorktreeId)?.repoId ?? null) : null
  )
  const projectName = useAppStore(
    (s) => (repoId ? teamPanelProjectOf(s, repoId)?.name : null) ?? null
  )
  // Why joined: a string keeps the selector stable across unrelated store writes.
  const worktreeIdList = useAppStore((s) =>
    repoId ? (teamPanelProjectOf(s, repoId)?.worktreeIds.join('\n') ?? '') : ''
  )
  const activeScope = useMemo<TeamPanelScope | null>(
    () =>
      repoId && projectName
        ? {
            key: `${hostId ?? 'local'}|${repoId}`,
            target: gameInboxTargetOf(hostId),
            repoId,
            projectName,
            worktreeIds: new Set(worktreeIdList.split('\n').filter(Boolean))
          }
        : null,
    [hostId, projectName, repoId, worktreeIdList]
  )
  const heldKey = useAppStore((s) =>
    lastTeam && isRemoteMemberWorktreeActive(lastTeam.members, s) ? lastTeam.scope.key : null
  )
  const scope = heldKey !== null && lastTeam?.scope.key === heldKey ? lastTeam.scope : activeScope
  useEffect(() => {
    if (!scope) {
      // Why (review N2a): no project shown, so no Answered list may keep the last one's answers.
      useTeamPanelModelStore.setState({ scopeKey: null })
      return undefined
    }
    return poller.subscribe(scope, { background })
  }, [scope, background])
  // Why: an answer changes the Inbox count, and a Jev line the scene's bubble, now, not at the next 20 s read.
  // Why the graph: after a reload the host lists the lead only once it has this window's panes again.
  useEffect(() => {
    if (!scope) {
      return
    }
    const refreshNow = (): void => poller.refresh()
    const stops = [
      window.api.runtime.onGameOwnerQuestionsChanged?.(refreshNow),
      onGameOwnerQuestionsChanged(refreshNow),
      window.api.runtime.onGameAdvisorChanged?.(refreshNow),
      onGameAdvisorChanged(refreshNow),
      onRuntimeGraphFirstPublished(refreshNow)
    ]
    return () => stops.forEach((stop) => stop?.())
  }, [scope])
  // Why the shown panel only: the sidebar's rows alone keep the 20 s poll, which is the fallback here too.
  useEffect(() => {
    if (!scope || background) {
      return
    }
    const fleet = createTeamPanelFleetChangeRefresh(
      () => poller.refresh(),
      TEAM_FLEET_CHANGE_GAP_MS
    )
    const { target } = scope
    const stop =
      target.kind === 'environment'
        ? onGameFleetChanged((environmentId) => {
            if (environmentId === target.environmentId) {
              fleet.changed()
            }
          })
        : window.api.runtime.onGameFleetChanged?.(fleet.changed)
    return () => {
      stop?.()
      fleet.cancel()
    }
  }, [scope, background])
  const source = useTeamPanelModelStore((s) => s.source)
  const team =
    source.section.kind === 'ready' && source.section.value.kind === 'team'
      ? source.section.value
      : null
  // Why: game.state carries no question, so the team's own AskUserQuestions come from agent status.
  const teamAsks = useAppStore((s) => (team ? teamInboxAgentQuestionsOf(team, s).length : 0))
  const otherOpen = openQuestionCountOf(useOtherGameInboxGroups())
  const everyOpen = useOpenGameOwnerQuestionCount()
  const noTeam = !scope || hasNoTeam(source.section)
  const solo = useTeamPanelSoloModel(noTeam)
  return useMemo<TeamPanelModelSource>(() => {
    const noTeamModel = noTeam ? solo : null
    const shown: TeamPanelModelSource = noTeamModel
      ? { section: { kind: 'ready', value: noTeamModel }, retry: null }
      : source
    const { section } = shown
    // Why: the no-team model reads agent status alone, so it misses this project's own questions.
    const added = noTeamModel ? everyOpen - otherOpen : teamAsks
    if (added + otherOpen === 0 || section.kind !== 'ready') {
      return shown
    }
    const model = section.value
    const value = { ...model, inbox: withAddedInboxQuestions(model.inbox, added, otherOpen) }
    return { ...shown, section: { kind: 'ready', value } }
  }, [noTeam, solo, source, otherOpen, everyOpen, teamAsks])
}

/** The host the last model was read from; the sidebar reads the lead's history there (ORCA-1216 §6). */
export function useTeamPanelTarget(): RuntimeClientTarget | null {
  return useTeamPanelModelStore((s) => s.target)
}

/** The host the shown team was read from; null with no team, whose sessions this window placed itself. */
export function useTeamReadTarget(): RuntimeClientTarget | null {
  return useTeamPanelModelStore((s) =>
    s.source.section.kind === 'ready' && s.source.section.value.kind === 'team'
      ? s.sourceTarget
      : null
  )
}

/** The lead's pane as the last model read it, for what the panel sends it. */
export function useTeamLeadHandle(): string | null {
  return useTeamPanelModelStore((s) =>
    s.source.section.kind === 'ready' && s.source.section.value.kind === 'team'
      ? s.source.section.value.lead.terminalHandle
      : null
  )
}

/**
 * The last model kind any open panel read, for the activity bar's icon. Never polls: the bar is
 * always mounted, and game.state reads reviews and metrics on the host.
 */
export function useTeamPanelKind(): TeamPanelModel['kind'] | null {
  return useTeamPanelModelStore((s) =>
    s.source.section.kind === 'ready'
      ? s.source.section.value.kind
      : hasNoTeam(s.source.section)
        ? 'solo'
        : null
  )
}

/** The team the panel last read when it is `repoId`'s, for the + menu; never polls (ORCA-717). */
export function useTeamPanelGame(repoId: string | null): TeamPanelGameModel | null {
  return useTeamPanelModelStore((s) =>
    s.source.section.kind === 'ready' &&
    s.source.section.value.kind === 'team' &&
    s.source.section.value.repoId === repoId
      ? s.source.section.value
      : null
  )
}

/** The members the last model read, for the + menu's in-use tags; never polls (ORCA-717). */
export function useTeamPanelMembers(): readonly TeamMemberCard[] {
  return useTeamPanelModelStore((s) => membersOf(s.source))
}

/** The member whose pane is in this terminal tab, from the last model the panel read; never polls. */
export function useTeamMemberOfTab(tabId: string): TeamMemberCard | null {
  const members = useTeamPanelModelStore((s) => membersOf(s.source))
  const index = useAppStore((s) => members.findIndex((card) => isMemberInTab(card, tabId, s)))
  return members[index] ?? null
}
