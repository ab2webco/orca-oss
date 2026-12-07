import { translate } from '@/i18n/i18n'
import type { TeamMachine } from '../../../../shared/team-panel-model-types'
import type { HostAdvisor } from '../../../../shared/process-stats-types'
import {
  gameHostAdvisorAbsent,
  gameHostAdvisorRoutes
} from '../../../../shared/orchestrator-game-host-advisor'

function routerText(advisor: HostAdvisor): string {
  if (!advisor.installed) {
    return translate('teamPanel.machines.advisor.noMod', 'no mod')
  }
  switch (advisor.router) {
    case 'off':
      return translate('teamPanel.machines.advisor.routerOff', 'router off')
    case 'shadow':
      return translate('teamPanel.machines.advisor.routerShadow', 'router measuring')
    case 'active':
      return translate('teamPanel.machines.advisor.routerOn', 'router on')
  }
}

function hooksText(advisor: HostAdvisor): string {
  switch (advisor.hooks) {
    case 'none':
      return translate('teamPanel.machines.advisor.hooksNone', 'no Agent hooks')
    case 'global':
      return translate('teamPanel.machines.advisor.hooksGlobal', 'Agent hooks in home settings')
    case 'accounts':
      return translate(
        'teamPanel.machines.advisor.hooksAccounts',
        'Agent hooks in account settings'
      )
    case 'both':
      return translate(
        'teamPanel.machines.advisor.hooksBoth',
        'Agent hooks in home and account settings'
      )
  }
}

export function teamMachineAdvisorText(advisor: HostAdvisor): string {
  if (gameHostAdvisorAbsent(advisor)) {
    return translate('teamPanel.machines.advisor.none', 'Advisor not installed')
  }
  const detail = `${routerText(advisor)}, ${hooksText(advisor)}`
  return gameHostAdvisorRoutes(advisor)
    ? translate('teamPanel.machines.advisor.routing', 'Advisor routing: {{detail}}', { detail })
    : translate('teamPanel.machines.advisor.notRouting', 'Advisor not routing: {{detail}}', {
        detail
      })
}

/** The advisor on this host (ORCA-1606): its switches and hooks are per host, so each row says its own. */
export function TeamMachineAdvisor({
  machine
}: {
  machine: TeamMachine
}): React.JSX.Element | null {
  const advisor = machine.reading.kind === 'ok' ? machine.reading.advisor : undefined
  if (!advisor) {
    return null
  }
  const state = gameHostAdvisorAbsent(advisor)
    ? 'none'
    : gameHostAdvisorRoutes(advisor)
      ? 'routing'
      : 'idle'
  return (
    <small
      data-team-machine-advisor={state}
      data-team-machine-advisor-router={advisor.installed ? advisor.router : 'none'}
      data-team-machine-advisor-hooks={advisor.hooks}
      className="break-words text-[12px] text-muted-foreground"
    >
      {teamMachineAdvisorText(advisor)}
    </small>
  )
}
