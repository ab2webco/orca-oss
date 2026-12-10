import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'
import type { TeamPanelLook } from './use-team-panel-look'
import type { TeamPanelGameModel } from '../../../../shared/team-panel-model-types'
import { AdvisorCardRow } from './TeamAdvisorCardRow'
import { TeamStopBanner } from './TeamStopBanner'
import { TeamMemberCardRow } from './TeamMemberCardRow'
import { TeamLeadCardRow } from './TeamLeadCardRow'
import { TeamReadNotice } from './team-panel-read-error'
import { TeamStaleNotice } from './team-panel-stale-notice'
import type { SelectTeamPanelTab } from './team-panel-tab-definition'
import { TeamArcadeSection, type TeamArcadeActions } from './TeamArcadeSection'
import { TeamDroppedSection } from './TeamDroppedSection'
import { useTeamSidebarFocusedPaneKey } from '@/components/team-sidebar/team-sidebar-store'

// Why not its paneKey: the card's open state must hold even before the lead's pane is known.
const LEAD_KEY = 'lead'

export function TeamTabContent({
  model,
  look,
  selectTab,
  now,
  arcadeActions,
  onResume,
  onOpenTasks
}: {
  model: TeamPanelGameModel
  look: TeamPanelLook
  selectTab: SelectTeamPanelTab
  now: number
  /** Absent or null when the host cannot spend a play, which hides the arcade like the model's own null. */
  arcadeActions?: TeamArcadeActions | null
  /** Clears the STOP; absent or null hides Resume. */
  onResume?: (() => Promise<void>) | null
  onOpenTasks: () => void
}): React.JSX.Element {
  const focused = useTeamSidebarFocusedPaneKey()
  const [expanded, setExpanded] = useState<string | null>(focused)
  // Why: the Team sidebar's member selection opens that member's card here (ORCA-1652).
  useEffect(() => {
    if (focused) {
      setExpanded(focused)
    }
  }, [focused])
  const toggle = (key: string): void => setExpanded((open) => (open === key ? null : key))
  const game = look === 'game'
  return (
    <div className="flex flex-col pb-3">
      {model.stopped ? (
        <TeamStopBanner stopped={model.stopped} onResume={onResume ?? null} />
      ) : null}
      {game && model.arcade && arcadeActions ? (
        <TeamArcadeSection arcade={model.arcade} actions={arcadeActions} />
      ) : null}
      <TeamLeadCardRow
        lead={model.lead}
        showName={game}
        memberCount={model.members.length}
        expanded={expanded === LEAD_KEY}
        onToggle={() => toggle(LEAD_KEY)}
        selectTab={selectTab}
        now={now}
      />
      {model.advisor ? <AdvisorCardRow advisor={model.advisor} showName={game} /> : null}
      <TeamReadNotice />
      <TeamStaleNotice sources={model.staleSources} />
      {model.members.length === 0 ? (
        <div className="flex flex-col gap-1 px-3 py-6 text-xs text-muted-foreground">
          <p className="text-[13px] font-medium text-foreground">
            {translate('teamPanel.tabs.team.emptyTitle', 'No agents yet')}
          </p>
          <p>
            {translate(
              'teamPanel.tabs.team.emptyText',
              'Launch one from a ticket and it shows here.'
            )}
          </p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            data-team-view-tasks=""
            className="mt-1.5 self-start text-xs"
            onClick={onOpenTasks}
          >
            {translate('teamPanel.tabs.team.viewTasks', 'View tasks')}
          </Button>
        </div>
      ) : (
        model.members.map((card) => (
          <TeamMemberCardRow
            key={card.paneKey}
            card={card}
            showName={game}
            expanded={expanded === card.paneKey}
            onToggle={() => toggle(card.paneKey)}
            selectTab={selectTab}
            now={now}
          />
        ))
      )}
      <TeamDroppedSection dropped={model.dropped} />
    </div>
  )
}
