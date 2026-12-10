import { useEffect } from 'react'
import { toRuntimeExecutionHostId } from '../../../../shared/execution-host'
import type { GameInboxNotificationTarget } from '../../../../shared/notification-settings-types'
import { useAppStore } from '@/store'
import { activateAndRevealWorktree } from '@/lib/worktree-activation'
import { canShowRightSidebarForView } from '@/lib/right-sidebar-visibility'
import { useGameInboxAppState } from './game-inbox-app-state'
import { useTeamPanelTabStore } from '@/components/team-panel/team-panel-tab-store'
import { useTeamSidebarStore } from '@/components/team-sidebar/team-sidebar-store'
import {
  newGameOwnerQuestions,
  openGameOwnerQuestionCount,
  readGameOwnerQuestionsOfHost,
  type GameOwnerQuestionHost
} from './game-owner-questions-across-hosts'
import { environmentIdOfHost, isActiveGameProject } from './game-owner-question-groups'
import { onGameOwnerQuestionsChanged } from './game-owner-questions-signal'

function reachableEnvironmentKey(): string {
  const ids: string[] = []
  for (const [environmentId, status] of useAppStore.getState().runtimeStatusByEnvironmentId ?? []) {
    if (status?.status) {
      ids.push(environmentId)
    }
  }
  return ids.sort().join('\u0000')
}

// Why keep a failed host's last read: an offline host must not drop its questions from the count.
async function readAllHosts(
  environmentIds: readonly string[],
  previous: readonly GameOwnerQuestionHost[]
): Promise<GameOwnerQuestionHost[]> {
  const targets: (string | null)[] = [null, ...environmentIds]
  const reads = await Promise.allSettled(targets.map((id) => readGameOwnerQuestionsOfHost(id)))
  return reads.flatMap((read, index) => {
    if (read.status === 'fulfilled') {
      return [read.value]
    }
    const kept = previous.find((host) => host.environmentId === targets[index])
    return kept ? [kept] : []
  })
}

function announce(hosts: readonly GameOwnerQuestionHost[], next: GameOwnerQuestionHost[]): void {
  const state = useAppStore.getState()
  const active = {
    worktreeId: state.activeWorktreeId ?? null,
    environmentId: environmentIdOfHost(state.activeWorkspaceExecutionHostId)
  }
  for (const { environmentId, project, question } of newGameOwnerQuestions(hosts, next)) {
    void window.api.notifications.dispatch({
      source: 'game-owner-question',
      notificationId: `game-owner-question:${question.id}`,
      repoLabel: project.repoName,
      ownerQuestion: question.question,
      isActiveWorktree: isActiveGameProject({ environmentId, project }, active),
      gameInbox: { environmentId, worktreeId: project.worktreeId }
    })
  }
}

function openInboxAt(target: GameInboxNotificationTarget): void {
  const state = useAppStore.getState()
  const known = target.worktreeId ? state.getKnownWorktreeById(target.worktreeId) : undefined
  if (target.worktreeId && known) {
    activateAndRevealWorktree(
      target.worktreeId,
      target.environmentId
        ? { executionHostId: toRuntimeExecutionHostId(target.environmentId) }
        : undefined
    )
    // Why the Team view: Needs you at its top is the one home of an open question (ORCA-1652).
    useAppStore.getState().setActiveView('terminal')
    useAppStore.getState().setSidebarOpen(true)
    useTeamSidebarStore.getState().setView('team')
    return
  }
  // Why the Inbox with no workspace: Needs you is scoped to an open project, and this question has none here.
  if (!canShowRightSidebarForView(useAppStore.getState().activeView)) {
    state.setActiveView('terminal')
  }
  useTeamPanelTabStore.getState().select('inbox')
  state.setRightSidebarTab('team')
  state.setRightSidebarOpen(true)
}

/** Keeps every host's open owner questions, the dock count and a notification per new question. */
export function GameOwnerQuestionsWatcher(): null {
  const environmentKey = useAppStore(() => reachableEnvironmentKey())

  useEffect(() => {
    const environmentIds = environmentKey ? environmentKey.split('\u0000') : []
    let disposed = false
    let seq = 0
    const refresh = async (): Promise<void> => {
      const mine = ++seq
      const previous = useGameInboxAppState.getState().hosts
      const next = await readAllHosts(environmentIds, previous)
      // Why: a slower earlier read must not overwrite a later one.
      if (disposed || mine !== seq) {
        return
      }
      announce(useGameInboxAppState.getState().hosts, next)
      useGameInboxAppState.getState().setHosts(next)
      void window.api.notifications.setBadgeCount(openGameOwnerQuestionCount(next))
    }
    const refreshNow = (): void => void refresh()
    refreshNow()
    const stopLocal = window.api.runtime.onGameOwnerQuestionsChanged?.(refreshNow)
    const stopPaired = onGameOwnerQuestionsChanged(refreshNow)
    window.addEventListener('focus', refreshNow)
    return () => {
      disposed = true
      stopLocal?.()
      stopPaired()
      window.removeEventListener('focus', refreshNow)
    }
  }, [environmentKey])

  useEffect(() => window.api.notifications.onOpenGameInbox(openInboxAt), [])

  return null
}
