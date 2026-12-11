import React from 'react'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { StatusDot } from '@/components/StatusDot'
import {
  statusToneOfCi,
  teamAgeText,
  teamCiText,
  teamPrNumberText
} from '@/components/team-panel/team-card-text'
import { teamMemberCardLine } from '@/components/team-panel/team-card-line'
import { teamMemberStatusOf } from '@/components/team-panel/team-agent-status'
import { TEAM_ROW_LIT_CLASS, useTeamSceneHoverRow } from '@/components/team-scene/team-scene-hit'
import type { TeamMemberCard } from '../../../../shared/team-panel-model-types'
import { AgentAvatar } from './AgentAvatar'
import { AgentHomeNote, AgentHomeSection } from './agent-home-parts'
import { selectTeamSidebarRow } from './team-sidebar-follow'

/** Not on the team right now: waiting to start, paused until resumed, or its session closed. */
const INACTIVE: ReadonlySet<TeamMemberCard['condition']> = new Set(['queued', 'paused', 'gone'])

/** The members working on something now, as the lead Home's Team now lists them. */
export function activeTeamMembersOf(members: readonly TeamMemberCard[]): TeamMemberCard[] {
  return members.filter((one) => !INACTIVE.has(one.condition))
}

/**
 * What a member is doing, in words: its state's line, else the first line of its latest report
 * when the state says no more than its status. Never a command or a tool name (ORCA-1652).
 */
export function teamNowDoingOf(card: TeamMemberCard): { text: string; asks: boolean } {
  const line = teamMemberCardLine(card)
  const plain = line.text === teamMemberStatusOf(card).label
  const report =
    card.summary
      ?.split('\n')
      .find((one) => one.trim())
      ?.trim() ?? null
  return { text: plain && report && !line.attention ? report : line.text, asks: line.attention }
}

function NowRow({ card, now }: { card: TeamMemberCard; now: number }): React.JSX.Element {
  const { lit, rowProps } = useTeamSceneHoverRow<HTMLDivElement>(card.paneKey)
  const doing = teamNowDoingOf(card)
  const ciTone = card.pr ? statusToneOfCi(card.pr) : null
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
        className={cn(
          'flex w-full min-w-0 items-start gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
          lit && TEAM_ROW_LIT_CLASS
        )}
      >
        <AgentAvatar
          who={{
            role: 'member',
            key: card.paneKey,
            characterKey: card.characterKey,
            name: card.name
          }}
          status={teamMemberStatusOf(card).tone}
          size={24}
        />
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 items-baseline gap-2">
            <span className="min-w-0 flex-1 truncate text-[12.5px] font-medium text-foreground">
              {card.name}
            </span>
            {card.since !== null ? (
              <span className="shrink-0 tabular-nums text-[11px] text-muted-foreground">
                {teamAgeText(card.since, now)}
              </span>
            ) : null}
          </span>
          <span className="flex min-w-0 items-center gap-2">
            <span
              data-agent-home-doing=""
              className={cn(
                'min-w-0 flex-1 truncate text-xs',
                doing.asks ? 'text-agent-question-text' : 'text-muted-foreground'
              )}
            >
              {doing.text}
            </span>
            {card.pr ? (
              <span
                data-agent-home-pr=""
                title={[teamPrNumberText(card.pr), teamCiText(card.pr)].filter(Boolean).join(' · ')}
                className="inline-flex shrink-0 items-center gap-1 rounded-sm bg-muted px-1.5 font-mono text-[11px] text-foreground"
              >
                {ciTone ? <StatusDot tone={ciTone} /> : null}
                {teamPrNumberText(card.pr)}
              </span>
            ) : null}
          </span>
        </span>
      </button>
    </div>
  )
}

/** Team now: one row per active member, what it is doing, its PR and CI, and since when (ORCA-1652). */
export function AgentHomeNow({
  members,
  now
}: {
  members: readonly TeamMemberCard[]
  now: number
}): React.JSX.Element {
  const openTaskPage = useAppStore((s) => s.openTaskPage)
  const active = activeTeamMembersOf(members)
  return (
    <AgentHomeSection id="now" title={translate('teamSidebar.agent.teamNow', 'Team now')}>
      {active.length === 0 ? (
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
        <div className="-mx-2 flex flex-col">
          {active.map((card) => (
            <NowRow key={card.paneKey} card={card} now={now} />
          ))}
        </div>
      )}
    </AgentHomeSection>
  )
}
