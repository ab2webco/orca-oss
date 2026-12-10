import React from 'react'
import { useAppStore } from '@/store'
import { AdvisorCardRow } from '@/components/team-panel/TeamAdvisorCardRow'
import { TeamStopBanner } from '@/components/team-panel/TeamStopBanner'
import { TeamReadNoticeConnected } from '@/components/team-panel/team-panel-read-error'
import { TeamStaleNotice } from '@/components/team-panel/team-panel-stale-notice'
import { useTeamStopResume } from '@/components/team-panel/use-team-stop-resume'
import { useTeamPanelSettings } from '@/components/team-panel/use-team-panel-look'
import type { TeamPanelGameModel } from '../../../../shared/team-panel-model-types'

/**
 * What the Team tab said above its cards, now under the lead's header: a STOP and its Resume, a read
 * that failed or a stale source, and the advisor's line (ORCA-1652).
 */
export function AgentHomeLeadNotices({
  team,
  game
}: {
  team: TeamPanelGameModel
  game: boolean
}): React.JSX.Element {
  const onResume = useTeamStopResume(team)
  const panel = useTeamPanelSettings()
  // Why the plugin system too: Jev reaches a pane only through its plugin, and a kept report outlives it.
  const advisorShown = useAppStore((s) => panel.advisor && s.settings?.pluginSystemEnabled === true)
  return (
    <div data-agent-home-notices="" className="flex flex-col empty:hidden">
      {team.stopped ? <TeamStopBanner stopped={team.stopped} onResume={onResume} /> : null}
      <TeamReadNoticeConnected />
      <TeamStaleNotice sources={team.staleSources} />
      {advisorShown && team.advisor ? (
        <AdvisorCardRow advisor={team.advisor} showName={game} />
      ) : null}
    </div>
  )
}
