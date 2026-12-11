import React, { useState } from 'react'
import { Ellipsis } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { HoverCard, HoverCardContent, HoverCardTrigger } from '@/components/ui/hover-card'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { StatusDot } from '@/components/StatusDot'
import { Gauge, slotsFreeText } from '@/components/team-panel/team-panel-machine-gauges'
import { TeamMachineAdvisor } from '@/components/team-panel/team-panel-machine-advisor'
import { TeamMachineOffline } from '@/components/team-panel/team-panel-machine-offline'
import { openTeamHostsSettings } from '@/components/settings/team-hosts-link'
import { teamMachineGaugesOf, teamMachineWarningsOf } from '../../../../shared/team-machine-board'
import type { TeamMachine } from '../../../../shared/team-panel-model-types'
import type { TeamSidebarHostGroup } from './team-sidebar-model'

/** The machine a host group stands for, by the same key the group uses. */
export function teamMachineOfGroup(
  key: string,
  machines: readonly TeamMachine[]
): TeamMachine | null {
  return (
    machines.find(({ host }) =>
      host.kind === 'local' ? key === 'local' : key === `remote:${host.environmentId ?? host.name}`
    ) ?? null
  )
}

type HostMark = 'online' | 'loaded' | 'offline'

const HOST_TONE = { online: 'success', loaded: 'warning', offline: 'idle' } as const

/**
 * A host heading's mark: online, loaded or offline, never the members' working spinner, which on a
 * heading read as the host loading while every member idled (ORCA-1652).
 */
function hostMarkOf(group: TeamSidebarHostGroup, machine: TeamMachine | null): HostMark {
  if (!group.reachable || machine?.reading.kind === 'unreachable') {
    return 'offline'
  }
  return machine && teamMachineWarningsOf(machine).length > 0 ? 'loaded' : 'online'
}

function HostLoad({ machine }: { machine: TeamMachine }): React.JSX.Element {
  const gauges = teamMachineGaugesOf(machine)
  const warnings = teamMachineWarningsOf(machine)
  const free = machine.cap === null ? null : Math.max(0, machine.cap - machine.running)
  return (
    <div data-team-sidebar-host-card="" className="flex flex-col gap-2 text-xs">
      {gauges ? (
        <div className="flex flex-col gap-1.5">
          <Gauge
            name="cpu"
            label={translate('teamPanel.machines.cpu', 'CPU')}
            percent={gauges.cpu}
            warn={warnings.includes('busy')}
          />
          <Gauge
            name="memory"
            label={translate('teamPanel.machines.memory', 'Memory')}
            percent={gauges.memory}
            warn={warnings.includes('lowMemory')}
          />
          <Gauge
            name="disk"
            label={translate('teamPanel.machines.disk', 'Disk')}
            percent={gauges.disk}
            warn={warnings.includes('lowDisk')}
          />
        </div>
      ) : null}
      {free !== null ? <p className="text-muted-foreground">{slotsFreeText(free)}</p> : null}
      <TeamMachineOffline machine={machine} pairedOnly={false} />
      <TeamMachineAdvisor machine={machine} />
    </div>
  )
}

/**
 * A host's heading in Team: its name, a load mark and its count, the load on hover, and Reconnect and
 * the full hosts board in its menu, which the Team tab's Machines held (ORCA-1652).
 */
export function TeamSidebarHostHeader({
  group,
  machine
}: {
  group: TeamSidebarHostGroup
  machine: TeamMachine | null
}): React.JSX.Element {
  const [busy, setBusy] = useState(false)
  const remote = machine?.host.kind === 'remote' || group.key !== 'local'
  const reconnect = (): void => {
    setBusy(true)
    void Promise.resolve(window.api?.runtimeEnvironments?.retryConnectionsNow?.())
      .catch(() => undefined)
      .finally(() => setBusy(false))
  }
  const menuLabel = translate('teamSidebar.host.menu', 'Host options')
  const hostMark = hostMarkOf(group, machine)
  const heading = (
    <span className="flex min-w-0 flex-1 items-center gap-1.5">
      <span
        data-team-sidebar-host-mark={hostMark}
        data-status-tone={HOST_TONE[hostMark]}
        className="inline-flex shrink-0"
      >
        <StatusDot tone={HOST_TONE[hostMark]} />
      </span>
      <span className="truncate">{group.label}</span>
      {group.reachable ? null : <span>{translate('teamSidebar.host.offline', 'Offline')}</span>}
    </span>
  )
  return (
    <div
      data-team-sidebar-host-header=""
      className="group/host flex items-center gap-1 px-2 pb-0.5 pt-2 text-[11px] text-muted-foreground"
    >
      {machine ? (
        <HoverCard openDelay={300}>
          <HoverCardTrigger asChild>{heading}</HoverCardTrigger>
          <HoverCardContent side="right" align="start" className="w-60">
            <HostLoad machine={machine} />
          </HoverCardContent>
        </HoverCard>
      ) : (
        heading
      )}
      <span className="tabular-nums">{group.members.length}</span>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            data-team-sidebar-host-menu=""
            aria-label={menuLabel}
            className="size-4 text-muted-foreground opacity-0 group-hover/host:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
          >
            <Ellipsis className="size-3" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          {remote ? (
            <DropdownMenuItem
              data-team-sidebar-host-reconnect=""
              disabled={busy}
              onSelect={reconnect}
            >
              {translate('teamPanel.machines.reconnect', 'Reconnect')}
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onSelect={openTeamHostsSettings}>
            {translate('teamSidebar.hosts.open', 'Team hosts…')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}
