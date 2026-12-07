import { translate } from '@/i18n/i18n'
import type { TeamMachine } from '../../../../shared/team-panel-model-types'
import type { HostJev } from '../../../../shared/process-stats-types'

export function teamMachineJevText(jev: HostJev): string {
  if (!jev.installed) {
    return translate('teamPanel.machines.jev.none', 'Jev not installed')
  }
  switch (jev.router) {
    case 'off':
      return translate('teamPanel.machines.jev.off', 'Jev installed, router off')
    case 'shadow':
      return translate('teamPanel.machines.jev.shadow', 'Jev installed, router measuring')
    case 'active':
      return translate('teamPanel.machines.jev.active', 'Jev router on')
  }
}

/** Jev on this host (ORCA-1606): its switches are per host, so each row says its own. */
export function TeamMachineJev({ machine }: { machine: TeamMachine }): React.JSX.Element | null {
  const jev = machine.reading.kind === 'ok' ? machine.reading.jev : undefined
  if (!jev) {
    return null
  }
  return (
    <small
      data-team-machine-jev={jev.installed ? jev.router : 'none'}
      className="break-words text-[12px] text-muted-foreground"
    >
      {teamMachineJevText(jev)}
    </small>
  )
}
