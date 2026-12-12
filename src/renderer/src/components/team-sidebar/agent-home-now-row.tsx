import React, { useState } from 'react'
import { ChevronRight, House } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { StatusDot } from '@/components/StatusDot'
import {
  statusToneOfCi,
  teamAgeText,
  teamCiText,
  teamHostText,
  teamModelText,
  teamPrNumberText
} from '@/components/team-panel/team-card-text'
import { teamMemberStatusOf } from '@/components/team-panel/team-agent-status'
import { teamStewardMarkText } from '@/components/team-panel/team-steward-text'
import { TEAM_ROW_LIT_CLASS, useTeamSceneHoverRow } from '@/components/team-scene/team-scene-hit'
import { useLocalHostName } from '@/lib/use-local-host-name'
import type { TeamMemberCard } from '../../../../shared/team-panel-model-types'
import { AgentAvatar } from './AgentAvatar'
import { TeamSidebarMemberActions } from './TeamSidebarMemberActions'
import { selectTeamSidebarRow } from './team-sidebar-follow'

function PrChip({ card }: { card: TeamMemberCard }): React.JSX.Element | null {
  if (!card.pr) {
    return null
  }
  const tone = statusToneOfCi(card.pr)
  return (
    <span
      data-agent-home-pr=""
      title={[teamPrNumberText(card.pr), teamCiText(card.pr)].filter(Boolean).join(' · ')}
      className="inline-flex shrink-0 items-center gap-1 rounded-sm bg-muted px-1.5 font-mono text-[11px] text-foreground"
    >
      {tone ? <StatusDot tone={tone} /> : null}
      {teamPrNumberText(card.pr)}
    </span>
  )
}

function Fact({
  label,
  children
}: {
  label: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words text-foreground">{children}</dd>
    </>
  )
}

/**
 * One member in Team now, as an expandable card: collapsed, its face, name, machine, status and PR;
 * a click opens it in place with what it does, its report, PR, model and actions. A click never
 * opens its terminal: only the terminal icon does (owner, 2026-12-10).
 */
export function AgentHomeNowRow({
  card,
  doing,
  now
}: {
  card: TeamMemberCard
  doing: { text: string; asks: boolean }
  now: number
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const { lit, rowProps } = useTeamSceneHoverRow<HTMLDivElement>(card.paneKey)
  const localHostName = useLocalHostName()
  const status = teamMemberStatusOf(card)
  const machine = teamHostText(card.host, localHostName)
  const model = teamModelText(card.model)
  const stewardMark = teamStewardMarkText(card.steward, now)
  const openHome = translate('teamSidebar.agent.openHome', 'Open its Home')
  return (
    <div
      {...rowProps}
      data-agent-home-member={card.paneKey}
      data-expanded={open ? 'true' : 'false'}
      data-team-card-lit={lit ? '' : undefined}
      className={cn('rounded-md', open && 'bg-accent/40', lit && TEAM_ROW_LIT_CLASS)}
    >
      <button
        type="button"
        data-agent-home-row-toggle=""
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="flex w-full min-w-0 items-center gap-2.5 rounded-md px-2 py-1.5 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <AgentAvatar
          who={{
            role: 'member',
            key: card.paneKey,
            characterKey: card.characterKey,
            name: card.name
          }}
          status={status.tone}
          size={24}
        />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="flex min-w-0 items-baseline gap-1.5">
            <span className="max-w-full shrink-0 truncate text-[12.5px] font-medium text-foreground">
              {card.name}
            </span>
            <span
              data-agent-home-machine=""
              className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground"
            >
              {machine}
            </span>
            {stewardMark ? (
              <span
                data-team-steward-mark=""
                className="shrink-0 font-mono text-[11px] text-foreground/80"
              >
                {stewardMark}
              </span>
            ) : null}
          </span>
          <span
            className={cn(
              'truncate text-xs',
              status.asks ? 'text-agent-question-text' : 'text-muted-foreground'
            )}
          >
            {/* Why the line when it asks: what the member waits on (a permission prompt, an answer) is what the person acts on. */}
            {status.asks && status.line ? status.line : status.label}
          </span>
        </span>
        <PrChip card={card} />
        <ChevronRight
          aria-hidden
          className={cn(
            'size-3.5 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none',
            open && 'rotate-90'
          )}
        />
      </button>
      {open ? (
        <div data-agent-home-row-detail="" className="flex flex-col gap-2 px-2 pb-2 pl-[42px]">
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
            <Fact label={translate('teamSidebar.agent.machine', 'Machine')}>{machine}</Fact>
            {card.ticket?.title ? (
              <Fact label={translate('teamSidebar.agent.ticket', 'Ticket')}>
                {card.ticket.title}
              </Fact>
            ) : null}
            <Fact label={translate('teamSidebar.agent.doing', 'Doing')}>
              <span className={doing.asks ? 'text-agent-question-text' : undefined}>
                {doing.text}
              </span>
            </Fact>
            {card.summary ? (
              <Fact label={translate('teamSidebar.agent.latestReport', 'Latest report')}>
                <span className="line-clamp-4 whitespace-pre-line">{card.summary}</span>
              </Fact>
            ) : null}
            {card.pr ? (
              <Fact label={translate('teamSidebar.agent.pr', 'PR')}>
                {[teamPrNumberText(card.pr), teamCiText(card.pr)].filter(Boolean).join(' · ')}
              </Fact>
            ) : null}
            {model ? (
              <Fact label={translate('teamSidebar.agent.model', 'Model')}>{model}</Fact>
            ) : null}
            {card.since !== null ? (
              <Fact label={translate('teamSidebar.agent.elapsed', 'Elapsed')}>
                {teamAgeText(card.since, now)}
              </Fact>
            ) : null}
          </dl>
          <div className="flex items-center gap-0.5">
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  data-agent-home-open-home=""
                  aria-label={openHome}
                  className="text-muted-foreground hover:text-foreground"
                  onClick={() =>
                    selectTeamSidebarRow({
                      kind: 'member',
                      paneKey: card.paneKey,
                      worktreeId: card.worktreeId
                    })
                  }
                >
                  <House className="size-3.5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom">{openHome}</TooltipContent>
            </Tooltip>
            <TeamSidebarMemberActions
              card={card}
              offline={card.host.kind === 'remote' && !card.host.reachable}
            />
          </div>
        </div>
      ) : null}
    </div>
  )
}
