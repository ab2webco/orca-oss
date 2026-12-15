import type { ReactNode } from 'react'
import { StatusDot } from '@/components/StatusDot'
import { formatUsagePercentageLabel } from '@/components/status-bar/usage-percentage-label'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { useAppStore } from '@/store'
import { accountLimitsOf } from '../../../../shared/orchestrator-game-member-limit'
import { formatResetDuration } from '../../../../shared/rate-limit-reset-format'
import { gameReviewGateShownOf } from '../../../../shared/orchestrator-game-review-gate-shown'
import type { TeamAccount, TeamMemberCard } from '../../../../shared/team-panel-model-types'
import {
  clampUsedPercent,
  getDisplayedUsagePercentage,
  normalizeUsagePercentageDisplay,
  type UsagePercentageDisplay
} from '../../../../shared/usage-percentage-display'
import {
  statusToneOfCi,
  teamBranchParts,
  teamCiText,
  teamModelCreditText,
  teamPrNumberText,
  teamUsageBarClass
} from './team-card-text'
import { teamAccountWindowsOf } from './team-account-usage'
import { TeamStewardFold } from './TeamStewardFold'
import { TeamReviewGateBadge } from './TeamReviewGateBadge'

/** `wraps`: a sentence that must read whole at 320, where a path or tool may be cut. */
export type TeamFact = { key: string; label: string; value: ReactNode; wraps?: true }

/** A branch cut in the middle: the owner prefix gives way first, the ticket part stays whole. */
export function BranchText({ branch }: { branch: string }): React.JSX.Element {
  const { head, tail } = teamBranchParts(branch)
  return (
    <code title={branch} className="flex min-w-0 font-mono text-[11.5px]">
      {head ? <span className="min-w-0 shrink-[100] truncate">{head}</span> : null}
      <span className="min-w-0 truncate">{tail}</span>
    </code>
  )
}

const FILE_TOOLS = new Set(['Read', 'Edit', 'MultiEdit', 'Write', 'NotebookEdit'])

/** The file a reading or editing tool works on, whole; null for any other action. */
export function teamLiveFileOf(action: TeamMemberCard['liveAction']): string | null {
  return action?.kind === 'tool' && FILE_TOOLS.has(action.tool) && action.detail
    ? action.detail
    : null
}

// Why only these: the header above already shows what it does now, model, phase, time in state and host (owner).
function factsOf(card: TeamMemberCard): TeamFact[] {
  const credit = teamModelCreditText(card.model)
  const file = teamLiveFileOf(card.liveAction)
  const facts: (TeamFact | null)[] = [
    card.branch
      ? {
          key: 'branch',
          label: translate('teamPanel.card.detail.branch', 'Branch'),
          value: <BranchText branch={card.branch} />
        }
      : null,
    // Why the path only: the header names the file; the whole path is the detail, never a command.
    file
      ? {
          key: 'tool',
          label: translate('teamPanel.card.detail.file', 'File'),
          value: <code className="break-all font-mono text-[11.5px]">{file}</code>
        }
      : null,
    credit
      ? {
          key: 'modelChoice',
          label: translate('teamPanel.card.detail.modelChoice', 'Model choice'),
          value: credit,
          wraps: true as const
        }
      : null
  ]
  return facts.filter((fact): fact is TeamFact => fact !== null)
}

/** Label and value pairs; needs an `@container` ancestor to stack when narrow. */
export function TeamFactsGrid({ facts }: { facts: TeamFact[] }): React.JSX.Element {
  return (
    // Why stacked when narrow: beside a full label the value column is narrower than one word.
    <dl className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 @max-[16rem]:grid-cols-1 @max-[16rem]:gap-y-0">
      {facts.map((fact, index) => (
        <div key={fact.key} data-team-detail={fact.key} className="contents">
          <dt className={cn('text-muted-foreground', index > 0 && '@max-[16rem]:mt-1.5')}>
            {fact.label}
          </dt>
          <dd className={`min-w-0 text-foreground ${fact.wraps ? 'break-words' : 'truncate'}`}>
            {fact.value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function UsageBar({
  window,
  label,
  used,
  resetsAt,
  now,
  display
}: {
  window: 'session' | 'weekly'
  label: string
  used: number
  resetsAt: number | null | undefined
  now: number
  display: UsagePercentageDisplay
}): React.JSX.Element {
  const clamped = clampUsedPercent(used)
  const tone = teamUsageBarClass(clamped)
  const left = resetsAt != null ? formatResetDuration(resetsAt - now) : null
  return (
    <div data-team-usage={window} className="contents">
      <span className="text-muted-foreground">{label}</span>
      <div
        data-team-usage-track=""
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={clamped}
        aria-valuetext={formatUsagePercentageLabel(clamped, display)}
        className={`h-1 min-w-0 overflow-hidden rounded-full ${tone.track}`}
      >
        {/* Why: fill follows the chosen percentage; the colour still signals how much is used. */}
        <div
          data-team-usage-fill=""
          className={`h-full rounded-full ${tone.fill}`}
          style={{ width: `${getDisplayedUsagePercentage(clamped, display)}%` }}
        />
      </div>
      <span className="text-right tabular-nums text-muted-foreground">
        {formatUsagePercentageLabel(clamped, display)}
        {left ? ` · ${left}` : ''}
      </span>
    </div>
  )
}

function AccountUsage({ account, now }: { account: TeamAccount; now: number }): React.JSX.Element {
  const display = normalizeUsagePercentageDisplay(
    useAppStore((state) => state.usagePercentageDisplay)
  )
  // Why the host's own reading: the status bar shows it, and game.state has no reset times.
  const limits = useAppStore((state) => {
    if (!account.id) {
      return null
    }
    const settings = state.settings
    const active =
      account.provider === 'claude'
        ? (settings?.activeClaudeManagedAccountIdsByRuntime?.host ??
          settings?.activeClaudeManagedAccountId ??
          null)
        : (settings?.activeCodexManagedAccountIdsByRuntime?.host ??
          settings?.activeCodexManagedAccountId ??
          null)
    return accountLimitsOf(state.rateLimits, account.provider, account.id, active)
  })
  const { session, weekly } = teamAccountWindowsOf(account, limits)
  return (
    <div data-team-account="" className="flex min-w-0 flex-col gap-1.5">
      <span data-team-account-label="" className="truncate text-muted-foreground">
        {`${account.provider === 'codex' ? translate('teamPanel.card.usage.codex', 'Codex') : translate('teamPanel.card.usage.claude', 'Claude')} · ${account.email}`}
      </span>
      <div
        data-team-usage-grid=""
        className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5"
      >
        {session ? (
          <UsageBar
            window="session"
            label={translate('teamPanel.card.usage.session', '5 h')}
            used={session.usedPercent}
            resetsAt={session.resetsAt}
            now={now}
            display={display}
          />
        ) : null}
        {weekly ? (
          <UsageBar
            window="weekly"
            label={translate('teamPanel.card.usage.weekly', 'Week')}
            used={weekly.usedPercent}
            resetsAt={weekly.resetsAt}
            now={now}
            display={display}
          />
        ) : null}
      </div>
    </div>
  )
}

/** The open member card, as V30's `.more`: title, a facts grid, the PR chip and account bars. */
export function TeamMemberCardDetail({
  card,
  now,
  answer,
  hostWorktreeMissing = false,
  remove = null
}: {
  card: TeamMemberCard
  now: number
  answer: ReactNode
  hostWorktreeMissing?: boolean
  /** The card's Remove action, last so it never sits where Open or a PR is reached for. */
  remove?: ReactNode
}): React.JSX.Element {
  // Why not the summary: it is the last message's subject ("Re: Question"); the text is in Inbox.
  const title = card.ticket?.title ?? card.pr?.title ?? null
  const ci = card.pr ? teamCiText(card.pr) : null
  const ciTone = card.pr ? statusToneOfCi(card.pr) : null
  const gate = card.pr ? gameReviewGateShownOf(card.pr) : null
  return (
    <div
      data-team-card-detail=""
      className="@container flex min-w-0 flex-col gap-2.5 px-3 pb-3 pt-1 text-xs"
    >
      {answer}
      {title ? (
        <p data-team-card-title="" className="break-words text-[13px] font-medium text-foreground">
          {title}
        </p>
      ) : null}
      <TeamFactsGrid facts={factsOf(card)} />
      {card.steward ? (
        // Why folded: the Home shows what things are; the log is one click away (owner, ORCA-1652).
        <div className="-mx-3">
          <TeamStewardFold row={card.steward} foldKey={`member:${card.paneKey}`} now={now} />
        </div>
      ) : null}
      {hostWorktreeMissing ? (
        <p data-team-card-host-hint="" className="break-words text-muted-foreground">
          {translate(
            'teamPanel.card.detail.hostWorktreeMissing',
            "Add the host's repository to this window to open its terminal."
          )}
        </p>
      ) : null}
      {card.pr ? (
        // Why wrap: at the panel's narrowest width the review badge drops under the chip, not out of the card.
        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
          <a
            data-team-pr-chip=""
            href={card.pr.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex w-max max-w-full items-center gap-1.5 rounded-md bg-sidebar px-2 py-0.5 text-foreground hover:bg-sidebar-border"
          >
            {ciTone ? <StatusDot tone={ciTone} /> : null}
            <span className="truncate">{`${teamPrNumberText(card.pr)}${ci ? ` · ${ci}` : ''}`}</span>
          </a>
          {gate ? <TeamReviewGateBadge gate={gate} /> : null}
        </div>
      ) : null}
      {card.account ? <AccountUsage account={card.account} now={now} /> : null}
      {remove}
    </div>
  )
}
