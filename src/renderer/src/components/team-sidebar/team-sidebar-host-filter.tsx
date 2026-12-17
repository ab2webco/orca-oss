import React from 'react'
import { Check, Server, X } from 'lucide-react'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host'
import type { TeamSidebarProjectRow } from './use-team-sidebar-projects'

export type TeamSidebarHostOption = { hostId: string; label: string }

/** Every host that holds a project, this computer first. */
export function teamSidebarHostOptions(
  rows: readonly TeamSidebarProjectRow[]
): TeamSidebarHostOption[] {
  const byId = new Map<string, TeamSidebarHostOption>()
  for (const row of rows) {
    for (const host of row.hosts) {
      byId.set(host.hostId, byId.get(host.hostId) ?? { hostId: host.hostId, label: host.label })
    }
  }
  return [...byId.values()].sort(
    (a, b) =>
      Number(b.hostId === LOCAL_EXECUTION_HOST_ID) - Number(a.hostId === LOCAL_EXECUTION_HOST_ID) ||
      a.label.localeCompare(b.label)
  )
}

/**
 * The Projects heading's host filter: an icon that names its host in a tooltip, so no host name is
 * ever cut beside the search; the chosen host reads in full on its own chip (ORCA-1783).
 */
export function TeamSidebarHostFilter({
  hostId,
  options,
  onChange,
  className
}: {
  hostId: string | null
  options: readonly TeamSidebarHostOption[]
  onChange: (hostId: string | null) => void
  className?: string
}): React.JSX.Element {
  const allHosts = translate('teamSidebar.projects.host.all', 'All hosts')
  const chosen = options.find((one) => one.hostId === hostId)
  const label = translate('teamSidebar.projects.host.label', 'Host: {{host}}', {
    host: chosen?.label ?? allHosts
  })
  const items: (TeamSidebarHostOption | null)[] = [null, ...options]
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              data-team-sidebar-host-filter={hostId ?? 'all'}
              aria-label={label}
              className={cn(
                'shrink-0',
                chosen ? 'text-foreground' : 'text-muted-foreground',
                className
              )}
            >
              <Server className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="top" sideOffset={4}>
          {label}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="end" className="w-44">
        {items.map((item, index) => (
          <React.Fragment key={item?.hostId ?? 'all'}>
            {index === 1 ? <DropdownMenuSeparator /> : null}
            <DropdownMenuItem
              data-team-sidebar-host-option={item?.hostId ?? 'all'}
              onSelect={() => onChange(item?.hostId ?? null)}
            >
              <span className="flex-1 truncate">{item?.label ?? allHosts}</span>
              {(item?.hostId ?? null) === (chosen?.hostId ?? null) ? (
                <Check className="size-3.5" />
              ) : null}
            </DropdownMenuItem>
          </React.Fragment>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** The chosen host, whole, beside the chips; a click shows every host again. */
export function TeamSidebarHostChip({
  label,
  className,
  onClear
}: {
  label: string
  className: string
  onClear: () => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      data-team-sidebar-host-chip=""
      aria-label={translate(
        'teamSidebar.projects.host.clear',
        'Show every host, not only {{host}}',
        {
          host: label
        }
      )}
      onClick={onClear}
      className={cn(className, 'max-w-full')}
    >
      <Server className="size-3 shrink-0" aria-hidden="true" />
      <span className="min-w-0 [overflow-wrap:anywhere]">{label}</span>
      <X className="size-3 shrink-0" aria-hidden="true" />
    </button>
  )
}
