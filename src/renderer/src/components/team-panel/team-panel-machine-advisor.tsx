import { translate } from '@/i18n/i18n'
import type { TeamMachine } from '../../../../shared/team-panel-model-types'
import type { HostAdvisor } from '../../../../shared/process-stats-types'

export function teamMachineAdvisorText(advisor: HostAdvisor): string {
  if (!advisor.installed) {
    return translate('teamPanel.machines.advisor.none', 'Advisor not installed')
  }
  switch (advisor.router) {
    case 'off':
      return translate('teamPanel.machines.advisor.off', 'Advisor installed, router off')
    case 'shadow':
      return translate('teamPanel.machines.advisor.shadow', 'Advisor installed, router measuring')
    case 'active':
      return translate('teamPanel.machines.advisor.active', 'Advisor router on')
  }
}

/** Jev on this host (ORCA-1606): its switches are per host, so each row says its own. */
export function TeamMachineAdvisor({
  machine
}: {
  machine: TeamMachine
}): React.JSX.Element | null {
  const advisor = machine.reading.kind === 'ok' ? machine.reading.advisor : undefined
  if (!advisor) {
    return null
  }
  return (
    <small
      data-team-machine-advisor={advisor.installed ? advisor.router : 'none'}
      className="break-words text-[12px] text-muted-foreground"
    >
      {teamMachineAdvisorText(advisor)}
    </small>
  )
}
