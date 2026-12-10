import React from 'react'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { teamCiText } from '@/components/team-panel/team-card-text'
import { SidebarTeamAgentRow } from '@/components/sidebar/SidebarTeamAgentRow'
import { sidebarTeamRowActivity } from '@/components/sidebar/sidebar-team-row-lines'
import type { GamePanelLook } from '../../../../shared/orchestrator-game-panel'
import type { TeamMemberCard } from '../../../../shared/team-panel-model-types'
import { AgentHomeNote, AgentHomeSection } from './agent-home-parts'
import { selectTeamSidebarRow } from './team-sidebar-follow'
import { ROW_BUTTON } from './team-sidebar-sections'
import { cn } from '@/lib/utils'
import { TEAM_ROW_LIT_CLASS, useTeamSceneHoverRow } from '@/components/team-scene/team-scene-hit'

/** CI in words and the latest report: what the left row cannot hold. */
function nowExtraOf(card: TeamMemberCard): string | null {
  const parts = [card.pr ? teamCiText(card.pr) : null, card.summary]
  const shown = parts.filter((part): part is string => Boolean(part))
  return shown.length > 0 ? shown.join(' · ') : null
}

function NowRow({
  card,
  look,
  now
}: {
  card: TeamMemberCard
  look: GamePanelLook
  now: number
}): React.JSX.Element {
  const { lit, rowProps } = useTeamSceneHoverRow<HTMLDivElement>(card.paneKey)
  return (
    <div {...rowProps}>
      <button
        type="button"
        data-agent-home-member={card.paneKey}
        data-team-card-lit={lit ? '' : undefined}
        onClick={() =>
          selectTeamSidebarRow({
            kind: 'member',
            paneKey: card.paneKey,
            worktreeId: card.worktreeId
          })
        }
        className={cn(ROW_BUTTON, lit && TEAM_ROW_LIT_CLASS)}
      >
        <SidebarTeamAgentRow
          row={{ role: 'member', card }}
          look={look}
          showPr
          now={now}
          since={card.since}
          lines={{
            activity: sidebarTeamRowActivity({ role: 'member', card }),
            extra: nowExtraOf(card)
          }}
        />
      </button>
    </div>
  )
}

/**
 * What each member is doing now, its PR and CI and its latest report: the lead's Home adds this to the
 * left Team view's rows instead of repeating them by host (ORCA-1652).
 */
export function AgentHomeNow({
  members,
  look,
  now
}: {
  members: TeamMemberCard[]
  look: GamePanelLook
  now: number
}): React.JSX.Element {
  const openTaskPage = useAppStore((s) => s.openTaskPage)
  return (
    <AgentHomeSection id="now" title={translate('teamSidebar.agent.now', 'Now')}>
      {members.length === 0 ? (
        <div
          data-agent-home-empty="members"
          className="flex flex-wrap items-center justify-between gap-2"
        >
          <AgentHomeNote>
            {translate('teamPanel.tabs.team.emptyTitle', 'No agents yet')}
          </AgentHomeNote>
          <Button size="xs" variant="outline" onClick={() => openTaskPage()}>
            {translate('teamSidebar.add.fromTicket', 'Start from a ticket')}
          </Button>
        </div>
      ) : (
        members.map((card) => <NowRow key={card.paneKey} card={card} look={look} now={now} />)
      )}
    </AgentHomeSection>
  )
}
