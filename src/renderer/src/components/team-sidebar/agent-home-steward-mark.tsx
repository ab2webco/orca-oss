import React from 'react'
import { getIntlLocale, translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { TeamStewardSteps } from '@/components/team-panel/TeamStewardSteps'
import { teamStewardLiftText, teamStewardStampOf } from '@/components/team-panel/team-steward-text'
import { TEAM_ROW_LIT_CLASS, useTeamSceneHoverRow } from '@/components/team-scene/team-scene-hit'
import { TEAM_STEWARD_NAME, type TeamSteward } from '../../../../shared/team-panel-steward'
import { teamStewardLastMoveOf, teamStewardRecentOf } from '../../../../shared/team-steward-recent'
import { TEAM_STEWARD_ARROW } from '../../../../shared/team-steward-sign'
import { AgentAvatar } from './AgentAvatar'

const LATEST = 4

/** Its last change in words, `↑ Up to Opus 5.5 · high, 08:20`, or that it has made none. */
export function agentHomeStewardLastText(row: TeamSteward, now: number): string {
  const move = teamStewardLastMoveOf(row.steps)
  if (!move) {
    return translate('teamSidebar.agent.stewardNoChange', 'No change yet')
  }
  return translate('teamSidebar.agent.stewardLast', 'Last change: {{change}}, {{time}}', {
    change: teamStewardLiftText(move.lift, move.to),
    time: teamStewardStampOf(move.at, now, getIntlLocale())
  })
}

/**
 * The steward as one face in a Home header, beside the advisor's (owner, ORCA-1692): the hover
 * names it, says what it does and its last change, and lights it in the scene; a click opens its
 * latest changes. A recent raise or lower shows its arrow on the face, the Home's one mark of it.
 */
export function AgentHomeStewardMark({
  steward,
  now
}: {
  steward: TeamSteward | null | undefined
  now: number
}): React.JSX.Element | null {
  const { lit, rowProps } = useTeamSceneHoverRow<HTMLButtonElement>('steward')
  if (!steward) {
    return null
  }
  const name = TEAM_STEWARD_NAME
  const last = agentHomeStewardLastText(steward, now)
  const move = teamStewardLastMoveOf(steward.steps)
  const arrow = move && teamStewardRecentOf(move, now) ? TEAM_STEWARD_ARROW[move.lift] : null
  return (
    <Popover>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            <button
              {...rowProps}
              type="button"
              data-agent-home-steward=""
              aria-label={`${name}: ${last}`}
              className={cn(
                'relative grid size-6 place-items-center rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring/50',
                lit && TEAM_ROW_LIT_CLASS
              )}
            >
              <AgentAvatar
                who={{ role: 'steward', key: 'steward', characterKey: null, name }}
                status="idle"
                size={20}
                dot={false}
              />
              {arrow ? (
                <span
                  data-team-steward-mark={move?.lift}
                  aria-hidden
                  className="absolute -bottom-0.5 -right-0.5 grid size-3 place-items-center rounded-full bg-background font-mono text-[10px] leading-none text-foreground"
                >
                  {arrow}
                </span>
              ) : null}
            </button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom" className="max-w-64">
          <p className="font-medium">{name}</p>
          <p className="mt-0.5 break-words opacity-80">
            {translate(
              'teamSidebar.agent.stewardRole',
              "Picks each agent's model and effort as its work changes."
            )}
          </p>
          <p data-agent-home-steward-last="" className="mt-0.5 break-words opacity-80">
            {last}
          </p>
        </TooltipContent>
      </Tooltip>
      {/* Why bottom-end and w-64: it opens inside the panel, whole even at its narrowest. */}
      <PopoverContent
        side="bottom"
        align="end"
        collisionPadding={8}
        data-agent-home-steward-changes=""
        className="w-64 p-3 text-xs"
      >
        <p className="mb-1 font-medium text-foreground">
          {translate('teamSidebar.agent.stewardChanges', '{{name}}, latest changes', { name })}
        </p>
        {steward.steps.length > 0 || steward.plan !== 'none' || steward.cache ? (
          <TeamStewardSteps row={steward} limit={LATEST} />
        ) : (
          <p className="text-muted-foreground">{last}</p>
        )}
      </PopoverContent>
    </Popover>
  )
}
