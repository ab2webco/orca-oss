import React from 'react'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { teamAdvisorSourceText } from '@/components/team-panel/TeamAdvisorCardRow'
import { useTeamPanelSettings } from '@/components/team-panel/use-team-panel-look'
import type { TeamAdvisorRow } from '../../../../shared/team-panel-model-types'
import { AgentAvatar } from './AgentAvatar'
import { cn } from '@/lib/utils'
import { TEAM_ROW_LIT_CLASS, useTeamSceneHoverRow } from '@/components/team-scene/team-scene-hit'

/** The advisor watching the team, as one mark in the lead's header; its line is the hover (ORCA-1652). */
export function AgentHomeAdvisorMark({
  advisor
}: {
  advisor: TeamAdvisorRow | null | undefined
}): React.JSX.Element | null {
  const panel = useTeamPanelSettings()
  const { lit, rowProps } = useTeamSceneHoverRow<HTMLSpanElement>('advisor')
  // Why the plugin system too: the advisor reaches a pane only through its plugin, and a kept report outlives it.
  const shown = useAppStore((s) => panel.advisor && s.settings?.pluginSystemEnabled === true)
  if (!shown || !advisor) {
    return null
  }
  const name = translate('teamPanel.advisor.name', 'Wizard')
  const label = translate('teamSidebar.agent.advisorMark', '{{name}}, advisor ({{source}})', {
    name,
    source: teamAdvisorSourceText()
  })
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          {...rowProps}
          data-agent-home-advisor=""
          role="img"
          aria-label={label}
          tabIndex={0}
          className={cn(
            'grid size-6 place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
            lit && TEAM_ROW_LIT_CLASS
          )}
        >
          <AgentAvatar
            who={{ role: 'advisor', key: 'advisor', characterKey: null, name }}
            status="idle"
            size={20}
            dot={false}
          />
        </span>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="max-w-64">
        <p className="font-medium">{label}</p>
        {advisor.line ? <p className="mt-0.5 break-words opacity-80">{advisor.line}</p> : null}
      </TooltipContent>
    </Tooltip>
  )
}
