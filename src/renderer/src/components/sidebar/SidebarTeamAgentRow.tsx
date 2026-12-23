import React from 'react'
import { useTranslation } from 'react-i18next'
import {
  CircleCheck,
  CircleDashed,
  CircleX,
  Crown,
  GitBranch,
  GitMerge,
  GitPullRequest
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { branchName } from '@/lib/git-utils'
import { translate } from '@/i18n/i18n'
import { statusToneTextClass } from '@/components/status-tone'
import { teamAgentToneOf } from '@/components/team-panel/team-agent-status'
import { AgentAvatar } from '@/components/team-sidebar/AgentAvatar'
import {
  statusToneOfCi,
  teamCiText,
  teamPrNumberText,
  teamTicketBesideName
} from '@/components/team-panel/team-card-text'
import type { GamePanelLook } from '../../../../shared/orchestrator-game-panel'
import { isTicketTitle } from '../../../../shared/team-panel-member-names'
import { useAppStore } from '@/store'
import type { SidebarTeamRow } from './sidebar-team-roster'
import { agentNoNewsSince, quietRowStatus, SidebarRowAge } from './sidebar-row-age'
import type { SidebarTeamRowLines } from './sidebar-team-row-lines'
import { teamRowPrGlyph, type TeamRowPrGlyph } from './team-row-pr-glyph'

const PR_GLYPH_ICON: Record<TeamRowPrGlyph, typeof CircleCheck> = {
  merged: GitMerge,
  failed: CircleX,
  running: CircleDashed,
  passed: CircleCheck
}

type NameParts = { name: string; mono: string | null }

function namePartsOf(row: SidebarTeamRow, game: boolean): NameParts {
  if (row.role === 'lead') {
    return {
      name: game ? row.card.name : translate('teamPanel.lead.badge', 'Lead'),
      mono: row.card.branch ? branchName(row.card.branch) : null
    }
  }
  const ticket = row.card.ticket?.identifier ?? null
  // Why: plain mode names a member by its ticket; game mode by its character, with the ticket beside it.
  // A name that starts with its ticket is the ticket and its title, not a character; one that only mentions it is a name.
  if (!game || (ticket !== null && isTicketTitle(row.card.name))) {
    return { name: ticket ?? row.card.name, mono: null }
  }
  return { name: row.card.name, mono: teamTicketBesideName(row.card, true) }
}

/** V30's tree connector from the lead to a child row; -top-0.5 bridges the 2 px of card borders above. */
export const TEAM_CHILD_CONNECTOR_CLASS =
  "before:absolute before:-top-0.5 before:bottom-1/2 before:-left-[13px] before:w-[7px] before:rounded-bl-[5px] before:border-b before:border-l before:border-muted-foreground/40 before:content-['']"

/** V30's sidebar row: state dot, PR or branch icon, bold name, age. */
export const SidebarTeamAgentRow = React.memo(function SidebarTeamAgentRow({
  row,
  look,
  showPr,
  now,
  since,
  child = false,
  lines = null,
  actionSlot = null
}: {
  row: SidebarTeamRow
  look: GamePanelLook
  /** Card display's PR/MR link option; off, the row keeps the branch icon. */
  showPr: boolean
  now: number
  since: number | null
  /** Under the lead: V30's `.rw.child`, drawn with the tree connector. */
  child?: boolean
  /** V30's act-lines under the name; none when absent. */
  lines?: SidebarTeamRowLines | null
  /** Row actions drawn at the end of the activity line, which makes room, so the name, ticket, PR chip and age stay whole. */
  actionSlot?: 'hover' | 'always' | null
}): React.JSX.Element {
  // Why: a memo row whose props stay the same on a language switch must relabel itself.
  useTranslation()
  const { name, mono } = namePartsOf(row, look === 'game')
  const pr = row.role === 'member' && showPr ? row.card.pr : null
  const ciTone = pr ? statusToneOfCi(pr) : null
  const KindIcon = pr ? GitPullRequest : GitBranch
  const hasLines = Boolean(lines?.activity || lines?.extra)
  // Why the local entry: only this host's own panes report when they last sent news.
  const noNewsSince = useAppStore((s) =>
    agentNoNewsSince(s.agentStatusByPaneKey.get(row.card.paneKey), now)
  )
  const prGlyph = pr ? teamRowPrGlyph(pr) : null
  const PrGlyphIcon = prGlyph ? PR_GLYPH_ICON[prGlyph] : null
  return (
    <div
      data-sidebar-team-row={row.role}
      data-team-row-child={child ? '' : undefined}
      // Why isolate: the selection fill (main.css `::after`) sits under the row's content.
      className={cn('relative isolate flex w-full min-w-0 flex-col', hasLines && 'pb-1')}
    >
      <div
        className={cn(
          '@container/team-row relative flex h-6.5 w-full min-w-0 items-center gap-[7px] text-[12.5px]',
          child && TEAM_CHILD_CONNECTOR_CLASS
        )}
      >
        <AgentAvatar
          who={{
            role: row.role,
            key: row.role === 'lead' ? 'lead' : row.card.paneKey,
            characterKey: row.card.characterKey,
            name: row.card.name
          }}
          status={quietRowStatus(teamAgentToneOf(row), noNewsSince)}
          size={20}
        />
        <span
          data-team-row-part="kind"
          data-kind={pr ? 'pr' : 'branch'}
          data-ci-tone={ciTone ?? undefined}
          className={cn(
            'grid shrink-0 place-items-center',
            ciTone ? statusToneTextClass(ciTone) : 'text-muted-foreground'
          )}
        >
          <KindIcon className="size-3" aria-hidden="true" />
        </span>
        {/* Why flex-wrap in a one-line box: a ticket that cannot show "ORCA-…" wraps out of sight instead of leaving a fragment. */}
        <span
          data-team-row-part="name"
          className="flex h-4.5 min-w-0 flex-1 flex-wrap items-center overflow-hidden"
        >
          {row.role === 'lead' ? (
            <Crown
              data-game-lead-crown=""
              className="mr-[5px] size-3 shrink-0 text-foreground"
              aria-label={translate('teamPanel.lead.badge', 'Lead')}
            />
          ) : null}
          {/* Why the name keeps its width and the ticket truncates: at 220 px the name is what tells rows apart. */}
          <b className="max-w-full shrink-0 truncate font-medium text-foreground">{name}</b>
          {mono ? (
            <span
              data-team-row-ticket=""
              className="ml-1.5 min-w-[6ch] flex-1 basis-0 truncate font-mono text-[11.5px] text-muted-foreground"
            >
              {mono}
            </span>
          ) : null}
        </span>
        {pr ? (
          <span
            data-team-row-part="pr"
            data-pr-glyph={prGlyph ?? undefined}
            title={[teamPrNumberText(pr), teamCiText(pr)].filter(Boolean).join(' · ')}
            className={cn(
              'flex shrink-0 items-center gap-0.5 font-mono text-[11px] tabular-nums',
              ciTone ? statusToneTextClass(ciTone) : 'text-muted-foreground'
            )}
          >
            {PrGlyphIcon ? <PrGlyphIcon className="size-3" aria-hidden="true" /> : null}
            {/* Why: nested under its lead at 220 px, the number cut the name to one letter; the title keeps it. */}
            <span data-team-row-pr-number="" className="@max-[176px]/team-row:hidden">
              {teamPrNumberText(pr)}
            </span>
          </span>
        ) : null}
        <SidebarRowAge since={since} noNewsSince={noNewsSince} now={now} />
      </div>
      {/* Why pl-[46px]: the act-lines start under the name, past the avatar, the icon and their gaps. */}
      {lines?.activity ? (
        <span
          data-team-row-part="act"
          data-asks={lines.activity.asks ? '' : undefined}
          className={cn(
            '-mt-1 truncate pl-[46px] text-[11.5px] leading-4',
            actionSlot === 'always' && 'pr-16',
            actionSlot === 'hover' && 'group-focus-within/row:pr-16 group-hover/row:pr-16',
            lines.activity.asks ? 'text-agent-question-text' : 'text-muted-foreground'
          )}
        >
          {lines.activity.text}
        </span>
      ) : null}
      {lines?.extra ? (
        <span
          data-team-row-part="extra"
          className={cn(
            'truncate pl-[46px] text-[11.5px] leading-4 text-muted-foreground',
            !lines.activity && '-mt-1'
          )}
        >
          {lines.extra}
        </span>
      ) : null}
    </div>
  )
})
