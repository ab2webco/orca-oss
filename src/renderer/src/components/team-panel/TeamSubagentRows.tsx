import { AgentStateDot } from '@/components/AgentStateDot'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { useAppStore } from '@/store'
import type { TeamAgentFacts } from '../../../../shared/team-panel-model-types'
import { teamAgeText, teamHelperStateText, teamHelperTypeText } from './team-card-text'
import { teamHelpersOf, type TeamHelpers } from './team-member-helpers'
import { subagentDotState } from '../../../../shared/agent-subagent-dot-state'

type SubagentCard = Pick<TeamAgentFacts, 'paneKey' | 'subagents'>

/** A card's subagents from game.state, else from this window's hooks: an older host sends none (ORCA-1012). */
export function useTeamHelpers(card: SubagentCard): TeamHelpers {
  const local = useAppStore((state) => state.agentStatusByPaneKey.get(card.paneKey)?.subagents)
  return teamHelpersOf(card.subagents ?? local)
}

/** One nested row per subagent under its agent's card: type, task, state and time since it started. */
export function TeamSubagentRows({
  card,
  now,
  inset
}: {
  card: SubagentCard
  now: number
  /** Lines the rows up under the card's text: past the face, or past the status column. */
  inset: 'face' | 'status'
}): React.JSX.Element | null {
  const { helpers } = useTeamHelpers(card)
  if (helpers.length === 0) {
    return null
  }
  return (
    <ul
      data-team-subagents=""
      aria-label={translate('teamPanel.card.helper.list', 'Subagents')}
      className={cn('flex min-w-0 flex-col pb-2 pr-3', inset === 'face' ? 'pl-8' : 'pl-7')}
    >
      {helpers.map((helper) => {
        const age = helper.startedAt !== null ? teamAgeText(helper.startedAt, now) : ''
        const type = teamHelperTypeText(helper.agentType)
        return (
          <li
            key={helper.id}
            data-team-subagent=""
            data-subagent-state={helper.state}
            className="flex min-w-0 items-start gap-2 border-l border-sidebar-border py-1 pl-2.5 text-[11.5px]"
          >
            <span className="flex h-4 shrink-0 items-center">
              <AgentStateDot state={subagentDotState(helper.state)} />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              {/* Why wrap: at the panel's narrowest the state and age move below before the type is cut. */}
              <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                <code
                  data-team-subagent-type=""
                  title={type}
                  className="min-w-0 truncate font-mono text-foreground"
                >
                  {type}
                </code>
                <span data-team-subagent-meta="" className="ml-auto shrink-0 text-muted-foreground">
                  {[teamHelperStateText(helper.state), age].filter(Boolean).join(' · ')}
                </span>
              </span>
              {helper.task || helper.model ? (
                <span
                  data-team-subagent-task=""
                  title={helper.task ?? undefined}
                  className="min-w-0 truncate text-muted-foreground"
                >
                  {helper.model ? <code className="font-mono">{helper.model}</code> : null}
                  {helper.model && helper.task ? ' · ' : null}
                  {helper.task}
                </span>
              ) : null}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
