import React, { useState } from 'react'
import { GitPullRequest, Square } from 'lucide-react'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { TeamOpenTerminalButton } from '@/components/team-panel/TeamOpenTerminalButton'
import { useTeamMemberRemove } from '@/components/team-panel/TeamMemberRemoveAction'
import { teamPrNumberText } from '@/components/team-panel/team-card-text'
import type { TeamMemberCard } from '../../../../shared/team-panel-model-types'

const ICON_BUTTON = 'size-5 text-muted-foreground hover:text-foreground'

function StopAction({
  card,
  offline
}: {
  card: TeamMemberCard
  offline: boolean
}): React.JSX.Element | null {
  const remove = useTeamMemberRemove(card)
  const [open, setOpen] = useState(false)
  if (!remove) {
    return null
  }
  const label = translate('teamSidebar.member.stop', 'Stop and remove')
  const blocked = offline
    ? translate('teamSidebar.member.stopOffline', 'Its host is offline; Orca cannot reach it.')
    : null
  return (
    <Popover open={open} onOpenChange={(next) => setOpen(next && !blocked)}>
      <Tooltip>
        <TooltipTrigger asChild>
          <PopoverTrigger asChild>
            {/* Why aria-disabled, not disabled: a disabled button gets no hover, so its reason never shows. */}
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              data-team-member-stop=""
              aria-label={label}
              aria-disabled={blocked ? true : undefined}
              className={cn(ICON_BUTTON, blocked && 'cursor-default opacity-50')}
            >
              <Square className="size-3" />
            </Button>
          </PopoverTrigger>
        </TooltipTrigger>
        <TooltipContent side="top">{blocked ?? label}</TooltipContent>
      </Tooltip>
      {/* Why bottom-end and w-48: it opens inside the panel, whole even at its 220 px minimum. */}
      <PopoverContent side="bottom" align="end" collisionPadding={8} className="w-48 p-3 text-xs">
        <p className="break-words text-foreground">{remove.confirmText}</p>
        <div className="mt-2.5 flex justify-end gap-2">
          <Button variant="ghost" size="xs" onClick={() => setOpen(false)}>
            {translate('teamPanel.card.removeCancel', 'Cancel')}
          </Button>
          <Button
            variant="destructive"
            size="xs"
            data-team-member-stop-confirm=""
            onClick={() => {
              setOpen(false)
              remove.run()
            }}
          >
            {remove.label}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}

/** A member row's own actions, one click each: its terminal, its PR, and stop (ORCA-1652). */
export function TeamSidebarMemberActions({
  card,
  offline,
  className
}: {
  card: TeamMemberCard
  offline: boolean
  className?: string
}): React.JSX.Element {
  const prLabel = card.pr
    ? translate('teamSidebar.member.openPr', 'Open {{pr}}', { pr: teamPrNumberText(card.pr) })
    : null
  return (
    <div data-team-member-actions="" className={cn('flex items-center gap-0.5', className)}>
      <TeamOpenTerminalButton session={card} name={card.name} />
      {card.pr && prLabel ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              asChild
              variant="ghost"
              size="icon-xs"
              className={ICON_BUTTON}
              data-team-member-pr=""
            >
              <a href={card.pr.url} target="_blank" rel="noreferrer" aria-label={prLabel}>
                <GitPullRequest className="size-3" />
              </a>
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top">{prLabel}</TooltipContent>
        </Tooltip>
      ) : null}
      <StopAction card={card} offline={offline} />
    </div>
  )
}
