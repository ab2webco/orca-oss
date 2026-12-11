import React, { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { getIntlLocale, translate } from '@/i18n/i18n'
import type { TeamSteward } from '../../../../shared/team-panel-steward'
import { TeamStewardSteps } from './TeamStewardSteps'
import { teamStewardStampOf } from './team-steward-text'

// Why module memory: a Home remounts on every selection, and the owner's choice must outlast that.
const opened = new Set<string>()
const LATEST = 4

/**
 * The steward on a Home: one muted line with its last change, folded by default; a click opens the
 * latest moves in place and is remembered per lead or member (owner, ORCA-1652).
 */
export function TeamStewardFold({
  row,
  foldKey
}: {
  row: TeamSteward
  foldKey: string
}): React.JSX.Element {
  const [open, setOpen] = useState(() => opened.has(foldKey))
  const last = row.steps.at(-1) ?? null
  const summary = last
    ? `${last.to}, ${teamStewardStampOf(last.at, Date.now(), getIntlLocale())}`
    : translate('teamPanel.steward.noChange', 'no change yet')
  const toggle = (): void => {
    const next = !open
    if (next) {
      opened.add(foldKey)
    } else {
      opened.delete(foldKey)
    }
    setOpen(next)
  }
  return (
    <div data-team-steward-folded={open ? 'open' : 'closed'} className="px-3 pb-1.5 text-xs">
      <button
        type="button"
        data-team-steward-fold=""
        aria-expanded={open}
        onClick={toggle}
        className="flex w-full min-w-0 items-center gap-1 rounded text-left text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <ChevronRight
          aria-hidden
          className={cn('size-3 shrink-0 transition-transform', open && 'rotate-90')}
        />
        <span className="shrink-0">{translate('teamPanel.card.detail.steward', 'Steward')}</span>
        <span aria-hidden>·</span>
        <span className="min-w-0 truncate">{summary}</span>
      </button>
      {open ? (
        <div className="mt-1 pl-4">
          <TeamStewardSteps row={row} explainer={false} limit={LATEST} />
        </div>
      ) : null}
    </div>
  )
}
