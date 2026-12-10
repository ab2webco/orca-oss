import React from 'react'
import { translate } from '@/i18n/i18n'
import { useTeamPanelModel } from '@/components/team-panel/use-team-panel-model'
import { TeamPanelMachinesTab } from '@/components/team-panel/team-panel-machines-tab'

/** The anchor the status bar's hosts menu and the Team sidebar's host headers open. */
export const TEAM_HOSTS_SECTION_ID = 'team-hosts'

const NO_TAB = (): void => undefined

/** Every host the team runs on, with its gauges and the "n of m" summary the Team tab's Machines had. */
export function TeamHostsSection(): React.JSX.Element | null {
  const { section } = useTeamPanelModel()
  const model = section.kind === 'ready' ? section.value : null
  if (!model || model.kind !== 'team') {
    return null
  }
  const machines = model.machines?.kind === 'ready' ? model.machines.value : null
  return (
    <section
      id={TEAM_HOSTS_SECTION_ID}
      data-settings-section={TEAM_HOSTS_SECTION_ID}
      className="space-y-2"
    >
      <div className="space-y-0.5">
        <h3 className="text-sm font-medium">
          {translate('teamSidebar.hosts.title', 'Team hosts')}
        </h3>
        <p className="text-xs text-muted-foreground">
          {translate(
            'teamSidebar.hosts.description',
            'Load, disk and free slots on each machine {{project}} runs members on.',
            { project: model.projectName }
          )}
        </p>
      </div>
      {machines ? (
        <div className="rounded-lg border border-border">
          <TeamPanelMachinesTab value={machines} model={model} selectTab={NO_TAB} />
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          {translate('teamSidebar.hosts.unread', 'The hosts have not answered yet.')}
        </p>
      )}
    </section>
  )
}
