import { useCallback, useEffect, useMemo, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { activateAndRevealWorktree } from '@/lib/worktree-activation'
import { useProjectSettingLayers } from '@/components/team-panel/team-panel-setting-layers'
import {
  refreshTeamPanelModel,
  useTeamPanelKind
} from '@/components/team-panel/use-team-panel-model'
import { refreshGameLeadHandles } from '@/components/team-panel/game-lead-handles'
import { useStartTeam } from '@/components/team-panel/use-start-team'
import { useLocalHostName } from '@/lib/use-local-host-name'
import {
  teamProjectLeadBlocksStart,
  useTeamProjectLead,
  useWorktreeProject
} from '@/components/team-sidebar/team-project-lead'
import { refreshTeamSidebarLeads } from '@/components/team-sidebar/use-team-sidebar-leads'
import { useLeadStart } from '@/components/team-sidebar/team-start-lead'
import { rememberLeadAccount } from '@/components/team-sidebar/team-lead-account-memory'
import type { LeadAccountStart } from '@/components/team-sidebar/team-lead-account-start'
import type { NewTabAccountRow } from '../../../../shared/new-tab-account-choice'
import { resolveOrchestratorGameIntegrations } from '../../../../shared/orchestrator-game-config'
import {
  accountCheckOf,
  leadCheckOf,
  projectCheckOf,
  trackerCheckOf,
  type OnboardingCheck,
  type TrackerConnection
} from './onboarding-checks'

function openSettingsPane(pane: 'accounts' | 'integrations'): void {
  const state = useAppStore.getState()
  state.openSettingsTarget({ pane, repoId: null })
  state.openSettingsPage()
}

export type GuidedProject = { check: OnboardingCheck; fix: () => void }

/** A project with an open workspace; the fix adds one, or opens the project's first workspace. */
export function useGuidedProject(): GuidedProject {
  const repoCount = useAppStore((s) => s.repos.length)
  const activeWorktreeId = useAppStore((s) => s.activeWorktreeId)
  const check = projectCheckOf({ repoCount, activeWorktreeId })
  const fix = useCallback(() => {
    const state = useAppStore.getState()
    const worktrees = state.repos.flatMap((repo) => state.worktreesByRepo[repo.id] ?? [])
    const first = worktrees.find((one) => one.isMainWorktree) ?? worktrees[0]
    if (state.repos.length > 0 && first) {
      activateAndRevealWorktree(first.id)
      return
    }
    state.openModal('add-repo')
  }, [])
  return { check, fix }
}

export type GuidedAccount = {
  check: OnboardingCheck
  /** Who the lead starts as, when known. */
  label: string | null
  /** Orca's accounts with their quota; empty when only the system login exists. */
  rows: readonly NewTabAccountRow[]
  /** The account the lead will start on; null is the system login. */
  selectedId: string | null
  select: (accountId: string) => void
  local: boolean
  labelOf: (accountId: string | null) => string
  fix: () => void
}

function preselectedOf(start: LeadAccountStart): string | null {
  switch (start.kind) {
    case 'direct':
    case 'blocked':
      return start.accountId
    case 'pick':
      return start.preselectedId
  }
}

/**
 * The Claude account the lead will start on. A paired or SSH host's own login cannot be read here,
 * so it reads green only once that host's lead runs, which proves the login (ORCA-1652).
 */
export function useGuidedAccount(leadRuns: boolean): GuidedAccount {
  const lead = useLeadStart(null)
  const repoId = useAppStore((s) =>
    s.activeWorktreeId ? (s.getKnownWorktreeById(s.activeWorktreeId)?.repoId ?? null) : null
  )
  const [picked, setPicked] = useState<string | null>(null)
  const preselected = preselectedOf(lead.start)
  const selectedId =
    picked && lead.rows.some((row) => row.id === picked && !row.disabled) ? picked : preselected
  const check: OnboardingCheck = lead.local
    ? accountCheckOf(
        picked && selectedId === picked
          ? { kind: 'direct', accountId: picked, known: true }
          : lead.start
      )
    : leadRuns
      ? { kind: 'ok', detail: null }
      : { kind: 'unknown' }
  const label = check.kind === 'ok' && lead.local ? lead.labelOf(selectedId) : null
  const select = useCallback(
    (accountId: string) => {
      setPicked(accountId)
      if (repoId) {
        rememberLeadAccount(repoId, accountId)
      }
    },
    [repoId]
  )
  return {
    check,
    label,
    rows: lead.rows,
    selectedId,
    select,
    local: lead.local,
    labelOf: lead.labelOf,
    fix: () => openSettingsPane('accounts')
  }
}

function trackerConnectionOf(provider: string | null): {
  connection: TrackerConnection
  retry: (() => Promise<void>) | null
} {
  const state = useAppStore.getState()
  const of = (checked: boolean, connected: boolean): TrackerConnection =>
    !checked ? 'checking' : connected ? 'connected' : 'disconnected'
  switch (provider) {
    case 'plane':
      return {
        connection: of(state.planeStatusChecked, state.planeStatus.connected),
        retry: () => state.checkPlaneConnection(true)
      }
    case 'linear':
      return {
        connection: of(state.linearStatusChecked, state.linearStatus.connected),
        retry: () => state.checkLinearConnection(true)
      }
    case 'jira':
      return {
        connection: of(state.jiraStatusChecked, state.jiraStatus.connected),
        retry: () => state.checkJiraConnection()
      }
    case 'github':
    case 'gitlab': {
      const tool = provider === 'github' ? state.preflightStatus?.gh : state.preflightStatus?.glab
      return {
        connection: !state.preflightStatusChecked
          ? 'checking'
          : tool
            ? tool.authenticated
              ? 'connected'
              : 'disconnected'
            : 'unknown',
        retry: () => state.refreshPreflightStatus({ force: true })
      }
    }
    case null:
    default:
      return { connection: 'unknown', retry: null }
  }
}

export type GuidedTracker = {
  check: OnboardingCheck
  provider: string | null
  /** The tracker project orca.yaml names, when it names one. */
  project: string | null
  fix: () => void
  retry: () => void
}

/** The project's tracker from its layers; none set is a pass, a signed-out one is red. */
export function useGuidedTracker(): GuidedTracker {
  const repoId = useAppStore((s) =>
    s.activeWorktreeId ? (s.getKnownWorktreeById(s.activeWorktreeId)?.repoId ?? null) : null
  )
  const { layers } = useProjectSettingLayers(repoId)
  const todo = useMemo(() => resolveOrchestratorGameIntegrations(layers).todo, [layers])
  const provider = todo && todo !== 'off' ? todo.provider : null
  const named = todo && todo !== 'off' ? todo.project : undefined
  const project = typeof named === 'string' ? named : (named?.[0] ?? null)
  // Why read these: the store re-renders this hook when a connection read lands.
  useAppStore(
    useShallow((s) => [
      s.planeStatusChecked,
      s.planeStatus.connected,
      s.linearStatusChecked,
      s.linearStatus.connected,
      s.jiraStatusChecked,
      s.jiraStatus.connected,
      s.preflightStatusChecked,
      s.preflightStatus
    ])
  )
  const { connection, retry } = trackerConnectionOf(provider)
  useEffect(() => {
    if (connection === 'checking' && retry) {
      void retry()
    }
    // Why provider only: one read per tracker shown, not one per render while it runs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [provider])
  return {
    check: trackerCheckOf({ provider, connection }),
    provider,
    project,
    fix: () => openSettingsPane('integrations'),
    retry: () => void retry?.()
  }
}

export type GuidedLead = {
  check: OnboardingCheck
  /** Starts the lead on the picked account; null with no workspace to start it in. */
  start: ((claudeAccountId: string | null) => void) | null
  retry: () => void
  /** Hosts that did not answer whether they run this project's lead; they note, never block. */
  unreadHosts: readonly string[]
}

/**
 * Starting the lead: green once the project's team reads a live lead, here or on another host (then
 * no second one is offered), red when none shows in time.
 */
export function useGuidedLead(now: number): GuidedLead {
  const hasLead = useTeamPanelKind() === 'team'
  const startTeam = useStartTeam()
  const worktreeId = useAppStore((s) => s.activeWorktreeId)
  const projectLead = useTeamProjectLead(useWorktreeProject(worktreeId))
  const localHostName = useLocalHostName()
  const [startedAt, setStartedAt] = useState<number | null>(null)
  const startable = teamProjectLeadBlocksStart(projectLead) ? null : startTeam
  const start = useMemo(
    () =>
      startable
        ? (claudeAccountId: string | null) => {
            setStartedAt(Date.now())
            startable('lead', claudeAccountId)
          }
        : null,
    [startable]
  )
  const leadElsewhere =
    projectLead.kind === 'lead' ? (projectLead.lead.hostLabel ?? localHostName) : null
  return {
    check: leadCheckOf({
      hasLead,
      hasWorkspace: startTeam !== null,
      startedAt,
      now,
      leadElsewhere
    }),
    start,
    unreadHosts: projectLead.kind === 'unread' ? projectLead.hosts : [],
    retry: () => {
      setStartedAt(null)
      refreshGameLeadHandles()
      refreshTeamPanelModel()
      refreshTeamSidebarLeads()
    }
  }
}
