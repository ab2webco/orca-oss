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
import { teamAgentMarkOf, teamAgentToneOf } from '@/components/team-panel/team-agent-status'
import { AgentAvatar } from '@/components/team-sidebar/AgentAvatar'
import {
  statusToneOfCi,
  teamAgeLabel,
  teamAgeText,
  teamCiText,
  teamPrNumberText,
  teamTicketBesideName
} from '@/components/team-panel/team-card-text'
import type { GamePanelLook } from '../../../../shared/orchestrator-game-panel'
import { isTicketTitle } from '../../../../shared/team-panel-member-names'
import type { SidebarTeamRow } from './sidebar-team-roster'
import type { SidebarTeamRowLines } from './sidebar-team-row-lines'
import { teamRowPrGlyph, type TeamRowPrGlyph } from './team-row-pr-glyph'

const PR_GLYPH_ICON: Record<TeamRowPrGlyph, typeof CircleCheck> = {
  merged: GitMerge,
  failed: CircleX,
  running: CircleDashed,
  passed: CircleCheck
}

type NameParts = { name: string; mono: string | null }

function namePartsOf(
  row: SidebarTeamRow,
  game: boolean,
  leadBranch: string | null | undefined
): NameParts {
  if (row.role === 'lead') {
    const branch = leadBranch === undefined ? row.card.branch : leadBranch
    return {
      name: game ? row.card.name : translate('teamPanel.lead.badge', 'Lead'),
      mono: branch ? branchName(branch) : null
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
  actionSlot = null,
  plainLeadBranch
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
  /**
   * Team's lead row: face, name, state and time, with no crown or branch icon beside the face, and
   * this branch, or none (ORCA-1783). Absent: the row as every other list draws it.
   */
  plainLeadBranch?: string | null
}): React.JSX.Element {
  // Why: a memo row whose props stay the same on a language switch must relabel itself.
  useTranslation()
  const plainLead = row.role === 'lead' && plainLeadBranch !== undefined
  const { name, mono } = namePartsOf(row, look === 'game', plainLeadBranch)
  const pr = row.role === 'member' && showPr ? row.card.pr : null
  const ciTone = pr ? statusToneOfCi(pr) : null
  const KindIcon = pr ? GitPullRequest : GitBranch
  const hasLines = Boolean(lines?.activity || lines?.extra)
  const ageLabel = since !== null ? teamAgeLabel(since, now) : undefined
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
          'relative flex h-6.5 w-full min-w-0 items-center gap-[7px] text-[12.5px]',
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
          status={teamAgentToneOf(row)}
          size={20}
          dot={teamAgentMarkOf(row)}
        />
        {plainLead ? null : (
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
        )}
        {/* Why basis auto: the name holds its width; the PR chip gives way before it (ORCA-1783). */}
        <span
          data-team-row-part="name"
          className="flex h-4.5 min-w-0 flex-[0_1_auto] items-center overflow-hidden"
        >
          {row.role === 'lead' && !plainLead ? (
            <Crown
              data-game-lead-crown=""
              className="mr-[5px] size-3 shrink-0 text-foreground"
              aria-label={translate('teamPanel.lead.badge', 'Lead')}
            />
          ) : null}
          <b className="min-w-0 truncate font-medium text-foreground">{name}</b>
        </span>
        {/* Why basis 0 and a zero-width lead-in: the ticket takes only room left over, and one that
            cannot show "ORCA-…" wraps onto the hidden second line instead of leaving a fragment. */}
        <span className="-ml-px flex h-4.5 min-w-0 flex-1 basis-0 flex-wrap items-center overflow-hidden">
          {mono ? (
            <>
              <span className="w-0" aria-hidden />
              <span
                data-team-row-ticket=""
                className="min-w-[6ch] flex-1 truncate font-mono text-[11.5px] text-muted-foreground"
              >
                {mono}
              </span>
            </>
          ) : null}
        </span>
        {pr ? (
          // Why the empty lead-in: a chip with no room wraps whole onto the hidden second line, never cut to "#1…".
          <span className="-ml-[7px] flex h-4 min-w-0 shrink-[1000] flex-wrap items-center justify-end overflow-hidden">
            <span className="w-[7px]" aria-hidden />
            <span
              data-team-row-part="pr"
              data-pr-glyph={prGlyph ?? undefined}
              title={[teamPrNumberText(pr), teamCiText(pr)].filter(Boolean).join(' · ')}
              className={cn(
                'flex h-4 shrink-0 items-center gap-0.5 font-mono text-[11px] tabular-nums',
                ciTone ? statusToneTextClass(ciTone) : 'text-muted-foreground'
              )}
            >
              {PrGlyphIcon ? <PrGlyphIcon className="size-3" aria-hidden="true" /> : null}
              {teamPrNumberText(pr)}
            </span>
          </span>
        ) : null}
        <span
          data-team-row-part="age"
          title={ageLabel}
          aria-label={ageLabel}
          className="shrink-0 text-[11px] tabular-nums text-muted-foreground"
        >
          {since !== null ? teamAgeText(since, now) : null}
        </span>
      </div>
      {/* Why pl-[46px]: the act-lines start under the name, past the avatar, the icon and their gaps; 27 with no icon. */}
      {lines?.activity ? (
        <span
          data-team-row-part="act"
          data-asks={lines.activity.asks ? '' : undefined}
          className={cn(
            '-mt-1 truncate text-[11.5px] leading-4',
            plainLead ? 'pl-[27px]' : 'pl-[46px]',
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
            'truncate text-[11.5px] leading-4 text-muted-foreground',
            plainLead ? 'pl-[27px]' : 'pl-[46px]',
            !lines.activity && '-mt-1'
          )}
        >
          {lines.extra}
        </span>
      ) : null}
    </div>
  )
})
