import React, { useEffect, useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { MoreHorizontal } from 'lucide-react'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useTeamPanelModel } from '@/components/team-panel/use-team-panel-model'
import { useTeamPanelTabStore } from '@/components/team-panel/team-panel-tab-store'
import {
  TeamPanelMachinesTab,
  teamMachinesAloneCopy,
  type TeamMachineExtras
} from '@/components/team-panel/team-panel-machines-tab'
import type {
  TeamHost,
  TeamMachine,
  TeamMemberCard
} from '../../../../shared/team-panel-model-types'
import { teamMachineKeyOf, teamMachinePageCardsOf } from '../../../../shared/team-machines-page'
import { AgentAvatar } from './AgentAvatar'
import { selectTeamSidebarRow } from './team-sidebar-follow'
import { TeamSkeletonRows } from './team-sidebar-skeleton'

const NO_TAB = (): void => undefined
const NO_MEMBERS: TeamMemberCard[] = []
const NO_MACHINES: TeamMachine[] = []

/** Opens Settings › Orca servers, on one host when given: where pairing, a host's settings and forgetting live. */
function openServers(environmentId?: string): void {
  const state = useAppStore.getState()
  state.openSettingsTarget({ pane: 'servers', repoId: null, sectionId: environmentId })
  state.openSettingsPage()
}

/** The systems each host reported: this Mac's from its own process, a paired host's from its status. */
function usePlatformOf(): (host: TeamHost) => string | null {
  const statuses = useAppStore((s) => s.runtimeStatusByEnvironmentId)
  return useMemo(() => {
    const local = window.api?.platform?.get?.().platform ?? null
    return (host) =>
      host.kind === 'local'
        ? local
        : host.environmentId
          ? (statuses.get(host.environmentId)?.status?.hostPlatform ?? null)
          : null
  }, [statuses])
}

/** A paired host's ⋯: its settings and Forget, both in Settings › Orca servers, which owns switching hosts. */
function MachineMenu({ host }: { host: Extract<TeamHost, { kind: 'remote' }> }): React.JSX.Element {
  const label = translate('teamSidebar.machines.menu', 'Actions for {{name}}', { name: host.name })
  const environmentId = host.environmentId ?? undefined
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          aria-label={label}
          title={label}
          data-team-machine-menu=""
          className="text-muted-foreground hover:text-foreground"
        >
          <MoreHorizontal className="size-3.5" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        <DropdownMenuItem data-team-machine-settings="" onSelect={() => openServers(environmentId)}>
          {translate('teamSidebar.machines.settings', 'Host settings…')}
        </DropdownMenuItem>
        <DropdownMenuItem
          data-team-machine-forget=""
          className="text-destructive focus:text-destructive"
          onSelect={() => openServers(environmentId)}
        >
          {translate('teamSidebar.machines.forget', 'Forget this machine…')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The members running on a machine; a click opens the member's Home. */
function MachineMembers({
  members
}: {
  members: readonly TeamMemberCard[]
}): React.JSX.Element | null {
  if (members.length === 0) {
    return null
  }
  return (
    <ul data-team-machine-members="" className="flex flex-col gap-0.5">
      {members.map((member) => (
        <li key={member.paneKey}>
          <button
            type="button"
            data-team-machine-member={member.paneKey}
            className="flex h-7 w-full min-w-0 items-center gap-2 rounded-md px-1 text-left text-[12.5px] text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            onClick={() =>
              selectTeamSidebarRow({
                kind: 'member',
                paneKey: member.paneKey,
                worktreeId: member.worktreeId
              })
            }
          >
            <AgentAvatar
              who={{
                role: 'member',
                key: member.paneKey,
                characterKey: member.characterKey,
                name: member.name
              }}
              status={member.status}
              size={20}
            />
            <span className="min-w-0 truncate">{member.name}</span>
          </button>
        </li>
      ))}
    </ul>
  )
}

/** Shown when this machine is the only one: what pairing gives, and the one way to start it. */
function PairNote(): React.JSX.Element {
  const copy = teamMachinesAloneCopy()
  return (
    <div data-team-machines-alone="" className="flex flex-col items-start gap-2 px-3 py-3">
      <p className="text-[13px] font-medium text-foreground">{copy.title}</p>
      <p className="text-xs text-muted-foreground">{copy.text}</p>
      <Button type="button" size="xs" data-team-machines-pair="" onClick={() => openServers()}>
        {translate('teamSidebar.machines.pair', 'Pair a machine')}
      </Button>
    </div>
  )
}

/**
 * The Machines rail page: one card per machine, this one first, with its system, load, memory, disk,
 * slots, advisor and the members running there, the single home of host health (ORCA-1652).
 */
export function TeamMachinesPage(): React.JSX.Element {
  // Why: the left sidebar is a memo boundary; without its own subscription it keeps its boot language.
  useTranslation()
  const { section } = useTeamPanelModel({ background: true })
  const platformOf = usePlatformOf()
  // Why publish: without a team, the hosts' readings are asked only while Machines is on screen.
  useEffect(() => {
    useTeamPanelTabStore.getState().publishShown('machines')
    return () => useTeamPanelTabStore.getState().publishShown(null)
  }, [])
  const model = section.kind === 'ready' ? section.value : null
  const read = model?.machines ?? null
  // Why an empty list for no reading: this machine alone still gets its note and the way to pair one.
  const machines = !model
    ? null
    : read === null || read.kind === 'unavailable'
      ? NO_MACHINES
      : read.kind === 'ready'
        ? read.value
        : null
  const members = model?.kind === 'team' ? model.members : NO_MEMBERS
  const cards = useMemo(
    () =>
      machines
        ? new Map(
            teamMachinePageCardsOf({ machines, members, platformOf }).map((card) => [
              card.key,
              card
            ])
          )
        : null,
    [machines, members, platformOf]
  )
  const extrasOf = (machine: TeamMachine): TeamMachineExtras => {
    const card = cards?.get(teamMachineKeyOf(machine.host))
    return {
      platform: card?.platform ?? null,
      menu: machine.host.kind === 'remote' ? <MachineMenu host={machine.host} /> : null,
      members: <MachineMembers members={card?.members ?? NO_MEMBERS} />
    }
  }
  const ordered = cards ? [...cards.values()].map((card) => card.machine) : null
  return (
    <div data-team-machines-page="" className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-worktree-sidebar-border pl-3 pr-2">
        <span className="text-[13px] font-semibold text-foreground">
          {translate('teamSidebar.rail.machines', 'Machines')}
        </span>
        {/* Why: with no reading the page says this machine is alone; a 0 beside it contradicts that. */}
        {ordered && ordered.length > 0 ? (
          <span className="text-xs tabular-nums text-muted-foreground">{ordered.length}</span>
        ) : null}
      </div>
      <div className="worktree-sidebar-scrollbar min-h-0 flex-1 overflow-y-auto pb-3">
        {read?.kind === 'error' ? (
          <p data-team-machines-error="" className="px-3 py-2 text-xs text-muted-foreground">
            {read.message}
          </p>
        ) : model && ordered ? (
          <TeamPanelMachinesTab
            value={ordered}
            model={model}
            selectTab={NO_TAB}
            extrasOf={extrasOf}
            aloneNote={<PairNote />}
          />
        ) : (
          <TeamSkeletonRows
            count={2}
            label={translate('teamSidebar.machines.loading', 'Reading the machines')}
          />
        )}
      </div>
    </div>
  )
}
