import React from 'react'
import { Crown, Loader2, RefreshCw } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { useLocalHostName } from '@/lib/use-local-host-name'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import type { TeamProjectLead } from './team-project-lead'
import { teamSidebarLeadName } from './team-sidebar-leads'
import { selectTeamSidebarLead } from './TeamSidebarLeads'
import { refreshTeamSidebarLeads } from './use-team-sidebar-leads'

/** `Mochi on mac-mini`: who the project's lead is and where it runs. */
export function teamProjectLeadWhere(
  lead: Extract<TeamProjectLead, { kind: 'lead' }>['lead'],
  localHostName: string
): string {
  return translate('teamSidebar.projectLead.where', '{{name}} on {{host}}', {
    name: teamSidebarLeadName(lead, null) ?? translate('teamSidebar.noLead.unnamed', 'The lead'),
    host: lead.hostLabel ?? localHostName
  })
}

/**
 * What a + menu says about the project's lead (ORCA-1783, D8): Go to it in Start's place, Start
 * disabled while a host answers, or a check beside Start when one did not; null with no lead.
 */
export function TeamProjectLeadItems({
  projectLead,
  className,
  iconClassName
}: {
  projectLead: TeamProjectLead
  className: string
  iconClassName: string
}): React.JSX.Element | null {
  const localHostName = useLocalHostName()
  switch (projectLead.kind) {
    case 'none':
      return null
    case 'lead':
      return (
        <DropdownMenuItem
          className={`items-start ${className}`}
          data-team-project-lead-go={projectLead.lead.key}
          onSelect={() => selectTeamSidebarLead(projectLead.lead)}
        >
          <Crown className={`mt-0.5 ${iconClassName}`} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span>{translate('teamSidebar.projectLead.goTo', 'Go to the lead')}</span>
            <span className="truncate text-[11px] font-normal text-muted-foreground">
              {teamProjectLeadWhere(projectLead.lead, localHostName)}
            </span>
          </span>
        </DropdownMenuItem>
      )
    case 'checking':
      return (
        <DropdownMenuItem
          className={`items-start ${className}`}
          data-team-project-lead-checking=""
          disabled
        >
          <Loader2 className={`mt-0.5 animate-spin ${iconClassName}`} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span>{translate('teamPanel.firstRun.startLead', 'Start the lead')}</span>
            <span className="truncate text-[11px] font-normal text-muted-foreground">
              {translate('teamSidebar.projectLead.checking', 'Checking the other hosts…')}
            </span>
          </span>
        </DropdownMenuItem>
      )
    case 'unread':
      return (
        <DropdownMenuItem
          className={`items-start ${className}`}
          data-team-project-lead-unread={projectLead.hosts.join(',')}
          // Why keep the menu open: the answer lands in this same item.
          onSelect={(event) => {
            event.preventDefault()
            refreshTeamSidebarLeads()
          }}
        >
          <RefreshCw className={`mt-0.5 ${iconClassName}`} />
          <span className="flex min-w-0 flex-1 flex-col">
            <span>{translate('teamSidebar.projectLead.checkAgain', 'Check the hosts again')}</span>
            <span className="truncate text-[11px] font-normal text-muted-foreground">
              {translate('teamSidebar.projectLead.unread', '{{hosts}} did not answer', {
                hosts: projectLead.hosts.join(', ')
              })}
            </span>
          </span>
        </DropdownMenuItem>
      )
  }
}
