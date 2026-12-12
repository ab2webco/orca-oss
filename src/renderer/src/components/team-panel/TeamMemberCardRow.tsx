import { LoaderCircle } from 'lucide-react'
import { teamStewardLastMoveOf, teamStewardRecentOf } from '../../../../shared/team-steward-recent'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import type { TeamMemberCard } from '../../../../shared/team-panel-model-types'
import {
  teamAgeText,
  teamHelpersCountText,
  teamModelText,
  teamPhaseText,
  teamTicketBesideName
} from './team-card-text'
import { teamMemberCardLine } from './team-card-line'
import { TeamHostName } from './TeamHostName'
import { TeamStatusMark } from './TeamStatusMark'
import { TeamCardFace } from './TeamCardFace'
import { TeamMemberCardDetail } from './TeamMemberCardDetail'
import { TeamOpenTerminalButton } from './TeamOpenTerminalButton'
import { TeamMemberRemoveAction } from './TeamMemberRemoveAction'
import { TeamMemberMoveAction } from './TeamMemberMoveAction'
import { TeamMemberCancelLaunchAction } from './TeamMemberCancelLaunchAction'
import { gameMoveTicketOf } from '../../../../shared/orchestrator-game-move-prompt'
import type { SelectTeamPanelTab } from './team-panel-tab-definition'
import { openTeamSession } from './team-session-open'
import { teamHostWorktreeMissing } from './team-session-host-worktree'
import { TeamSubagentRows, useTeamHelpers } from './TeamSubagentRows'
import { TEAM_ROW_LIT_CLASS, useTeamSceneHoverRow } from '../team-scene/team-scene-hit'

/** The live count of helpers (subagents) inside a member's session; nothing once they stop. */
function HelpersMark({ card }: { card: TeamMemberCard }): React.JSX.Element | null {
  const { running } = useTeamHelpers(card)
  if (running === 0) {
    return null
  }
  return (
    <span
      data-team-helpers=""
      className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground"
    >
      <LoaderCircle
        data-team-helpers-spinner=""
        className="size-3 shrink-0 motion-safe:animate-spin"
        aria-hidden="true"
      />
      {teamHelpersCountText(running)}
    </span>
  )
}

/** A row's meta as `model · a · b`; the model is mono, as V28 sets it. */
export function MetaLine({
  model,
  parts,
  steward
}: {
  model: string | null
  parts: (string | null)[]
  /** The steward's last move while recent, as `↑ high` (ORCA-1692). */
  steward?: string | null
}): React.JSX.Element | null {
  const shown = parts.filter((part): part is string => Boolean(part))
  if (!model && shown.length === 0) {
    return null
  }
  return (
    // Why wrap, not cut: at 320 the phase and age matter more than one line.
    <span
      data-team-meta=""
      className="flex min-w-0 flex-wrap items-center gap-x-1 text-[11.5px] text-muted-foreground/80"
    >
      {model ? (
        // Why wrap: a routed model (`Sonnet 5.5 → Opus 5.5 · high`) is wider than a 320 card.
        <code data-team-model="" className="min-w-0 break-words font-mono">
          {model}
        </code>
      ) : null}
      {steward ? (
        <span data-team-steward-mark="" className="font-mono text-foreground/80">
          {steward}
        </span>
      ) : null}
      {shown.length > 0 ? (
        <span className="min-w-0 break-words">{`${model || steward ? '· ' : ''}${shown.join(' · ')}`}</span>
      ) : null}
    </span>
  )
}

export function TeamMemberCardRow({
  card,
  showName,
  expanded,
  onToggle,
  selectTab,
  now
}: {
  card: TeamMemberCard
  showName: boolean
  expanded: boolean
  onToggle: () => void
  selectTab: SelectTeamPanelTab
  now: number
}): React.JSX.Element {
  const ticket = teamTicketBesideName(card, showName)
  // Why both ways: the scene lights this row's character, and hovering the row lights it there.
  const { lit, rowProps } = useTeamSceneHoverRow(card.paneKey)
  const shownName = showName ? card.name : (card.ticket?.identifier ?? card.name)
  // Why the pane: only its terminal can answer a prompt there, and the Inbox does not hold it (ORCA-1231).
  const inPane = card.ask?.kind === 'permission'
  const line = teamMemberCardLine(card)
  const answer = !card.needsYou ? null : inPane ? (
    <Button size="xs" onClick={() => void openTeamSession(card, shownName)}>
      {translate('teamPanel.card.answerInTerminal', 'Answer in its terminal')}
    </Button>
  ) : card.ask !== null ? (
    <Button size="xs" onClick={() => selectTab('inbox')}>
      {translate('teamPanel.card.answerInInbox', 'Answer in Inbox')}
    </Button>
  ) : null
  const moveTicket = gameMoveTicketOf(card)
  const action =
    answer ??
    (moveTicket ? (
      <TeamMemberMoveAction name={shownName} ticket={moveTicket} />
    ) : card.condition === 'queued' ? (
      <TeamMemberCancelLaunchAction card={card} />
    ) : null)
  const hostWorktreeMissing = useAppStore((state) =>
    teamHostWorktreeMissing(card, state.getKnownWorktreeById)
  )
  return (
    <article
      data-team-card="member"
      data-pane-key={card.paneKey}
      {...rowProps}
      // Why one surface: V30's .card.sel and .more read as one card, not loose text under a row.
      className={cn(
        'relative',
        expanded &&
          'mx-2 my-1 overflow-hidden rounded-lg border border-sidebar-border bg-sidebar-accent'
      )}
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={onToggle}
        className={cn(
          // Why pr-9: room for the terminal icon, a sibling drawn over the row's top-right corner.
          'flex w-full min-w-0 items-start gap-2.5 py-2 pr-9 text-left hover:bg-sidebar-accent',
          // Why indented: V28's Plain and Display looks set members under the lead (ORCA-1094).
          showName ? 'pl-3' : 'pl-5',
          expanded && 'bg-sidebar-accent',
          lit && TEAM_ROW_LIT_CLASS
        )}
      >
        {showName ? (
          <TeamCardFace
            who={{
              role: 'member',
              key: card.paneKey,
              characterKey: card.characterKey,
              name: card.name
            }}
          />
        ) : (
          <span data-team-status-column="" className="flex shrink-0 self-center">
            <TeamStatusMark status={card.status} />
          </span>
        )}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          {/* Why wrap: short of room, the host and then the ticket move below before the name is cut. */}
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 whitespace-nowrap">
            {showName ? (
              <span data-team-name="" className="min-w-0 truncate text-[13px] font-medium">
                {card.name}
              </span>
            ) : null}
            {ticket ? (
              <code className="shrink-0 font-mono text-[11.5px] text-muted-foreground">
                {ticket}
              </code>
            ) : null}
            <span
              data-team-host=""
              className="ml-auto shrink-0 text-right text-[11px] text-muted-foreground"
            >
              <TeamHostName host={card.host} />
            </span>
          </span>
          <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
            {showName ? <TeamStatusMark status={card.status} /> : null}
            {/* Why: the line names what the tone shows; the question itself is only in Inbox. */}
            <span
              className={cn(
                // Why queued wraps whole: its reason names the slot's holder, which a cut would hide.
                card.queue
                  ? 'break-words'
                  : card.needsYou
                    ? 'line-clamp-2 break-words'
                    : 'truncate',
                line.attention && 'text-status-attention'
              )}
            >
              {line.text}
            </span>
          </span>
          <MetaLine
            model={teamModelText(card.model)}
            steward={teamStewardRecentOf(teamStewardLastMoveOf(card.steward?.steps ?? []), now)}
            parts={[
              card.flowPhase ? teamPhaseText(card.flowPhase) : null,
              card.since !== null ? teamAgeText(card.since, now) : null,
              card.inFolder
                ? translate('teamPanel.card.inFolder', 'In the folder, no worktree')
                : null
            ]}
          />
          <HelpersMark card={card} />
        </span>
      </button>
      <span className="absolute right-2 top-2">
        <TeamOpenTerminalButton session={card} name={shownName} />
      </span>
      <TeamSubagentRows card={card} now={now} inset={showName ? 'face' : 'status'} />
      {/* Why empty:hidden: Move draws nothing without a lead pane, and its padding must go with it. */}
      {action && !expanded ? <div className="px-3 pb-2 empty:hidden">{action}</div> : null}
      {expanded ? (
        <TeamMemberCardDetail
          card={card}
          now={now}
          answer={action}
          hostWorktreeMissing={hostWorktreeMissing}
          remove={<TeamMemberRemoveAction card={card} />}
        />
      ) : null}
    </article>
  )
}
