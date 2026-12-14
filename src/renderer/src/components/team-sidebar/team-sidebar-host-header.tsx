import React, { useState } from 'react'
import { Ellipsis } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { StatusDot } from '@/components/StatusDot'
import { connectRuntimeEnvironmentAndRecordStatus } from '@/components/status-bar/runtime-environment-explicit-connect'
import { openTeamMachines } from './team-machines-open'
import { teamMachineWarningsOf } from '../../../../shared/team-machine-board'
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

const CONNECT_TIMEOUT_MS = 15_000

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

/**
 * A host's heading in Team: its name, a load mark and its count; a click opens its card on the
 * Machines page, the one home of host health, and a paired host's menu reconnects it (ORCA-1652).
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
  const environmentId = machine?.host.kind === 'remote' ? machine.host.environmentId : null
  const reconnect = (): void => {
    setBusy(true)
    // Why this host when known: redialing every paired host would interrupt the ones that answer.
    const dial = environmentId
      ? connectRuntimeEnvironmentAndRecordStatus(environmentId, CONNECT_TIMEOUT_MS)
      : window.api?.runtimeEnvironments?.retryConnectionsNow?.()
    void Promise.resolve(dial)
      .catch(() => undefined)
      .finally(() => setBusy(false))
  }
  const menuLabel = translate('teamSidebar.host.menu', 'Host options')
  const openLabel = translate('teamSidebar.host.openMachine', 'Open {{name}} in Machines', {
    name: group.label
  })
  const hostMark = hostMarkOf(group, machine)
  return (
    <div
      data-team-sidebar-host-header=""
      className="group/host flex items-center gap-1 px-2 pb-0.5 pt-2 text-[11px] text-muted-foreground"
    >
      <button
        type="button"
        data-team-sidebar-host-open=""
        aria-label={openLabel}
        title={openLabel}
        onClick={() => openTeamMachines(group.key)}
        className="flex min-w-0 flex-1 items-center gap-1.5 rounded-sm text-left hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <span
          data-team-sidebar-host-mark={hostMark}
          data-status-tone={HOST_TONE[hostMark]}
          className="inline-flex shrink-0"
        >
          <StatusDot tone={HOST_TONE[hostMark]} />
        </span>
        <span className="truncate">{group.label}</span>
        {group.reachable ? null : <span>{translate('teamSidebar.host.offline', 'Offline')}</span>}
      </button>
      <span className="tabular-nums">{group.members.length}</span>
      {remote ? (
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
            <DropdownMenuItem
              data-team-sidebar-host-reconnect=""
              disabled={busy}
              onSelect={reconnect}
            >
              {translate('teamPanel.machines.reconnect', 'Reconnect')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  )
}
