import React from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { useProjectSettingLayers } from '@/components/team-panel/team-panel-setting-layers'
import { ChevronRight, CircleAlert, Crown, FolderPlus, Loader2, RefreshCw } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'
import { TeamSidebarSectionLabel } from './team-sidebar-sections'
import { TeamStartLeadButton, type StartLead } from './team-start-lead'
import { useNow } from '@/components/dashboard/useNow'
import { statusToneTextClass } from '@/components/status-tone'
import { useLeadStartPending } from '@/components/team-panel/lead-start-pending'
import { leadCheckOf } from '@/components/onboarding/onboarding-checks'
import { cn } from '@/lib/utils'
import { useLocalHostName } from '@/lib/use-local-host-name'
import { StatusDot } from '@/components/StatusDot'
import type { TeamSidebarProjectRow } from './use-team-sidebar-projects'
import type { TeamProjectLead } from './team-project-lead'
import { refreshTeamSidebarLeads } from './use-team-sidebar-leads'

/**
 * A host that may run this project's lead did not answer: no second lead starts on a guess, and
 * the person can check again or start here knowingly (ORCA-1783).
 */
function TeamSidebarLeadUnread({
  projectName,
  hosts,
  onStartAnyway
}: {
  projectName: string | null
  hosts: readonly string[]
  onStartAnyway: (() => void) | null
}): React.JSX.Element {
  return (
    <div className="px-3 py-2">
      <div
        data-team-sidebar-lead-unread={hosts.join(',')}
        data-team-sidebar-notice=""
        className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-3"
      >
        <div className="flex min-w-0 items-start gap-2">
          <CircleAlert
            className={cn('mt-px size-4 shrink-0', statusToneTextClass('attention'))}
            aria-hidden="true"
          />
          <p className="min-w-0 text-[13px] font-medium text-foreground [overflow-wrap:anywhere]">
            {translate('teamSidebar.projectLead.unreadTitle', '{{hosts}} did not answer', {
              hosts: hosts.join(', ')
            })}
          </p>
        </div>
        <p className="text-xs text-muted-foreground">
          {projectName
            ? translate(
                'teamSidebar.projectLead.unreadLine',
                'It may run the lead of {{project}}. Starting one here could make a second lead.',
                { project: projectName }
              )
            : translate(
                'teamSidebar.projectLead.unreadLineNoProject',
                'It may run this project’s lead. Starting one here could make a second lead.'
              )}
        </p>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button type="button" size="xs" onClick={() => refreshTeamSidebarLeads()}>
            <RefreshCw className="size-3.5" aria-hidden="true" />
            {translate('teamSidebar.projectLead.checkAgainShort', 'Check again')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            data-team-sidebar-start-anyway=""
            disabled={!onStartAnyway}
            onClick={() => onStartAnyway?.()}
          >
            {translate('teamSidebar.projectLead.startAnyway', 'Start here anyway')}
          </Button>
        </div>
      </div>
    </div>
  )
}

/**
 * The Team view when this workspace's host runs no team: the project's lead on another host, which a
 * click opens, or one contained empty state with a single Start (ORCA-1652).
 */
export function TeamSidebarNoLead({
  projectName,
  projectLead,
  hasProject,
  onAddProject,
  configured,
  onStart,
  startControl = null,
  onSetUp,
  onSelectLead,
  workingHere = 0
}: {
  projectName: string | null
  /** The project's lead on any host; with one, Start is never offered. */
  projectLead: TeamSidebarLeadRow | null
  /** Any project is added; with none, only Add project is offered. */
  hasProject: boolean
  onAddProject: () => void
  /** The project already has a game setup (orca.yaml or this machine), so Set up is not offered. */
  configured: boolean
  onStart: (() => void) | null
  /** Replaces the plain Start with one that picks the account (ORCA-1652). */
  startControl?: React.ReactNode
  onSetUp: (() => void) | null
  onSelectLead: (row: TeamSidebarLeadRow) => void
  /** Agents working in this project with no lead; the owner chose the count alone (ORCA-1757). */
  workingHere?: number
}): React.JSX.Element {
  const localHostName = useLocalHostName()
  if (projectLead) {
    const name = projectLead.label ?? translate('teamSidebar.noLead.unnamed', 'The lead')
    const host = projectLead.hostLabel ?? localHostName
    return (
      <section data-team-sidebar-section="project-lead">
        <TeamSidebarSectionLabel
          title={translate('teamSidebar.noLead.projectLead', 'Project lead')}
        />
        <div className="px-1">
          <button
            type="button"
            data-team-sidebar-project-lead={projectLead.key}
            className="flex h-7 w-full min-w-0 items-center gap-[7px] rounded-md px-2 text-left text-[12.5px] text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            onClick={() => onSelectLead(projectLead)}
          >
            <Crown className="size-3 shrink-0 text-foreground" aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">
              {translate('teamSidebar.noLead.leadOn', '{{name}} · {{host}}', { name, host })}
            </span>
            <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
          </button>
        </div>
      </section>
    )
  }
  if (!hasProject) {
    return (
      <div className="px-3 py-2">
        <div
          data-team-sidebar-no-project=""
          data-team-sidebar-notice=""
          className="flex flex-col items-start gap-2 rounded-lg border border-border bg-muted/30 p-3"
        >
          <p className="text-[13px] font-medium text-foreground">
            {translate('teamSidebar.noProject.title', 'No projects yet')}
          </p>
          <Button type="button" size="xs" onClick={onAddProject}>
            <FolderPlus className="size-3.5" aria-hidden="true" />
            {translate('teamSidebar.noProject.add', 'Add project')}
          </Button>
        </div>
      </div>
    )
  }
  return (
    <div className="px-3 py-2">
      <div
        data-team-sidebar-no-lead=""
        data-team-sidebar-notice=""
        className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-3"
      >
        {/* Why wrap: a long repo name must read whole, never cut at its end. */}
        <div className="flex min-w-0 items-start gap-2">
          <Crown className="mt-px size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <p className="min-w-0 text-[13px] font-medium text-foreground [overflow-wrap:anywhere]">
            {projectName
              ? translate('teamSidebar.noLead.title', 'No lead in {{project}}', {
                  project: projectName
                })
              : translate('teamSidebar.empty.title', 'No lead in this project')}
          </p>
        </div>
        <p className="text-xs text-muted-foreground">
          {translate('teamSidebar.noLead.line', 'A lead runs the team and reports to you.')}
        </p>
        {workingHere > 0 ? (
          <p
            data-team-sidebar-no-lead-working={workingHere}
            className="flex items-center gap-1.5 text-xs font-medium text-foreground"
          >
            <StatusDot tone="info" glyph="spinner" />
            {workingHere === 1
              ? translate('teamSidebar.noLead.workingOne', '1 agent working here')
              : translate('teamSidebar.noLead.workingMany', '{{count}} agents working here', {
                  count: workingHere
                })}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
          {startControl ?? (
            <Button type="button" size="xs" disabled={!onStart} onClick={() => onStart?.()}>
              {translate('teamSidebar.noLead.start', 'Start lead')}
            </Button>
          )}
          {configured ? null : (
            <Button
              type="button"
              variant="link"
              size="xs"
              className="h-auto px-0 text-muted-foreground"
              disabled={!onSetUp}
              onClick={() => onSetUp?.()}
            >
              {translate('teamSidebar.noLead.setUp', 'Set up project')}
            </Button>
          )}
        </div>
      </div>
    </div>
  )
}

const hasKeys = (layer: object | undefined): boolean =>
  layer !== undefined && Object.keys(layer).length > 0

/** The active workspace's project: its repo and name, as the Team view's empty state names it. */
function useActiveProject(): { repoId: string | null; name: string | null } {
  return useAppStore(
    useShallow((s) => {
      const id = s.activeWorktreeId
      const worktree = id
        ? Object.values(s.worktreesByRepo)
            .flat()
            .find((one) => one.id === id)
        : undefined
      const repo = worktree ? s.repos.find((one) => one.id === worktree.repoId) : undefined
      return { repoId: repo?.id ?? null, name: repo?.displayName ?? null }
    })
  )
}

/** The empty state wired to the active project, its setup and the leads every host reports. */
export function TeamSidebarNoLeadConnected({
  projectRows,
  projectLead,
  projectLeadState,
  onStart,
  onStartAnyway,
  onSetUp,
  onSelectLead
}: {
  /** The Projects rows, whose live count says how many agents work here. */
  projectRows: readonly TeamSidebarProjectRow[]
  projectLead: TeamSidebarLeadRow | null
  /** Every host's answer about this project's lead; Start shows only once it is `none`. */
  projectLeadState: TeamProjectLead
  onStart: StartLead | null
  onStartAnyway: (() => void) | null
  onSetUp: (() => void) | null
  onSelectLead: (row: TeamSidebarLeadRow) => void
}): React.JSX.Element {
  const project = useActiveProject()
  const hasProject = useAppStore((s) => s.repos.length > 0)
  const openModal = useAppStore((s) => s.openModal)
  const { layers, read } = useProjectSettingLayers(project.repoId, { background: true })
  // Why unread counts as set up: offering Set up for a beat, then hiding it, reads as a glitch.
  const configured = !read || hasKeys(layers.project) || hasKeys(layers.local)
  const worktreeId = useAppStore((s) => s.activeWorktreeId)
  const startedAt = useLeadStartPending((s) =>
    worktreeId ? (s.startedAt[worktreeId] ?? null) : null
  )
  const now = useNow(1_000)
  // Why the onboarding's check: one rule says when a started lead is late enough to call failed.
  const start = leadCheckOf({ hasLead: false, hasWorkspace: true, startedAt, now })
  if (!projectLead && projectLeadState.kind === 'unread') {
    return (
      <TeamSidebarLeadUnread
        projectName={project.name}
        hosts={projectLeadState.hosts}
        onStartAnyway={onStartAnyway}
      />
    )
  }
  // Why not Start while a host has not answered: it may run this project's lead (ORCA-1783).
  const startable = projectLeadState.kind === 'none' ? onStart : null
  if (!projectLead && (start.kind === 'checking' || start.kind === 'fail')) {
    return (
      <TeamSidebarLeadStarting
        failed={start.kind === 'fail'}
        retry={<TeamStartLeadButton onStart={startable} />}
      />
    )
  }
  return (
    <TeamSidebarNoLead
      projectName={project.name}
      projectLead={projectLead}
      hasProject={hasProject}
      onAddProject={() => openModal('add-repo')}
      configured={configured}
      onStart={startable ? () => startable(null) : null}
      startControl={projectLead ? null : <TeamStartLeadButton onStart={startable} />}
      onSetUp={onSetUp}
      onSelectLead={onSelectLead}
      workingHere={projectRows.find((row) => row.name === project.name)?.working ?? 0}
    />
  )
}

/** Right after Start lead: the lead starting, or why it did not, never No lead (owner, ORCA-1652). */
function TeamSidebarLeadStarting({
  failed,
  retry
}: {
  failed: boolean
  retry: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="px-3 py-2">
      <div
        data-team-sidebar-lead-starting={failed ? 'failed' : 'starting'}
        data-team-sidebar-notice=""
        className="flex flex-col gap-2 rounded-lg border border-border bg-muted/30 p-3"
      >
        <div className="flex min-w-0 items-center gap-2">
          {failed ? (
            <CircleAlert
              className={cn('size-4 shrink-0', statusToneTextClass('attention'))}
              aria-hidden
            />
          ) : (
            <Loader2 className="size-4 shrink-0 animate-spin text-muted-foreground" aria-hidden />
          )}
          <p className="min-w-0 text-[13px] font-medium text-foreground">
            {failed
              ? translate('teamSidebar.leadStart.failed', 'The lead did not start')
              : translate('teamSidebar.leadStart.starting', 'Starting the lead…')}
          </p>
        </div>
        <p className="text-xs text-muted-foreground">
          {failed
            ? translate(
                'teamSidebar.leadStart.failedLine',
                'Its Claude tab opened but never registered as the lead. Check that tab, then try again.'
              )
            : translate(
                'teamSidebar.leadStart.startingLine',
                'Claude is opening in a new tab with the lead command.'
              )}
        </p>
        {failed ? <div>{retry}</div> : null}
      </div>
    </div>
  )
}
