import { cn } from '@/lib/utils'
import React, { useMemo, useRef } from 'react'
import { ChevronDown, Crown } from 'lucide-react'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useNewTabAgentAccounts } from '@/components/tab-bar/use-new-tab-agent-accounts'
import type {
  NewTabAccountDisabled,
  NewTabAccountRow
} from '../../../../shared/new-tab-account-choice'
import { leadAccountStartOf, type LeadAccountStart } from './team-lead-account-start'
import { rememberLeadAccount, rememberedLeadAccountOf } from './team-lead-account-memory'

export type StartLead = (claudeAccountId: string | null) => void

export type LeadStartContext = {
  start: LeadAccountStart
  /** False for a paired or SSH host, whose own login this Mac cannot read. */
  local: boolean
  labelOf: (accountId: string | null) => string
  /** Every Orca account the picker offers, with its quota; empty on the system login alone. */
  rows: readonly NewTabAccountRow[]
  /** Starts the lead and keeps the account for this project. */
  launch: (accountId: string | null) => void
}

const ROW = 'gap-2 rounded-[7px] px-2 py-1.5 text-[12px] leading-5'

function disabledText(reason: NewTabAccountDisabled): string {
  return reason === 'limited'
    ? translate('newTabMenu.account.limited', 'Limit reached')
    : translate('newTabMenu.account.signedOut', 'Signed out')
}

const percentText = (value: number | null): string =>
  value === null ? '–' : `${Math.round(value)}%`

/** An account's 5h and 7d use, or why it cannot start a lead now. */
export function leadAccountQuotaText(row: NewTabAccountRow): string {
  if (row.disabled) {
    return disabledText(row.disabled)
  }
  if (row.sessionPercent === null && row.weeklyPercent === null) {
    return translate('newTabMenu.account.noReading', 'No reading')
  }
  return translate('teamSidebar.startLead.quota', '5h {{session}} · 7d {{weekly}}', {
    session: percentText(row.sessionPercent),
    weekly: percentText(row.weeklyPercent)
  })
}

/** What Start lead offers in the active workspace: the accounts, the preselection, the launch. */
export function useLeadStart(onStart: StartLead | null): LeadStartContext {
  const worktreeId = useAppStore((s) => s.activeWorktreeId)
  const repoId = useAppStore((s) =>
    worktreeId ? (s.getKnownWorktreeById(worktreeId)?.repoId ?? null) : null
  )
  const accounts = useNewTabAgentAccounts(worktreeId ?? '')
  return useMemo(() => {
    // Why not local: a paired or SSH host launches on its own login, which this Mac cannot read.
    const provider = accounts.local ? accounts.providers.claude : null
    const start = leadAccountStartOf(provider, repoId ? rememberedLeadAccountOf(repoId) : null)
    return {
      start,
      local: accounts.local,
      rows: provider?.choice.kind === 'picker' ? provider.choice.rows : [],
      labelOf: (accountId) => accounts.labelOf('claude', accountId),
      launch: (accountId) => {
        if (!onStart) {
          return
        }
        if (repoId) {
          rememberLeadAccount(repoId, accountId)
        }
        onStart(accountId)
      }
    }
  }, [accounts, onStart, repoId])
}

function AccountItems({
  rows,
  preselectedId,
  labelOf,
  onPick,
  preselectedRef
}: {
  rows: readonly NewTabAccountRow[]
  preselectedId: string | null
  labelOf: (accountId: string | null) => string
  onPick: (accountId: string) => void
  preselectedRef: React.RefObject<HTMLDivElement | null>
}): React.JSX.Element {
  // Why the preselected first: a submenu entered by keyboard focuses its first row, so Enter starts it.
  const ordered = [
    ...rows.filter((row) => row.id === preselectedId),
    ...rows.filter((row) => row.id !== preselectedId)
  ]
  return (
    <>
      <DropdownMenuLabel className="px-2 pt-1.5 pb-1 text-[11px] font-medium text-muted-foreground">
        {translate('teamSidebar.startLead.pickTitle', 'Start the lead on')}
      </DropdownMenuLabel>
      {ordered.map((row) => (
        <DropdownMenuItem
          key={row.id}
          ref={row.id === preselectedId ? preselectedRef : undefined}
          data-team-start-lead-account={row.id}
          data-preselected={row.id === preselectedId ? 'true' : undefined}
          disabled={row.disabled !== null}
          onSelect={() => onPick(row.id)}
          className={`items-start ${ROW}`}
        >
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="break-all font-medium">{labelOf(row.id)}</span>
            <span className="whitespace-nowrap text-[11px] text-muted-foreground">
              {leadAccountQuotaText(row)}
            </span>
          </span>
        </DropdownMenuItem>
      ))}
    </>
  )
}

/** The account a direct start uses, as one quiet line; nothing while the accounts are unread. */
function directAccountText(
  start: LeadAccountStart,
  labelOf: (id: string | null) => string
): string | null {
  if (start.kind === 'direct') {
    return start.known ? labelOf(start.accountId) : null
  }
  if (start.kind === 'blocked') {
    return `${labelOf(start.accountId)} · ${disabledText(start.reason)}`
  }
  return null
}

/**
 * Start lead in the Team view's empty state: one account starts at once and names it; several open a
 * compact picker on the project's last or most-free account, which Enter starts (owner, ORCA-1652).
 */
export function TeamStartLeadButton({
  onStart,
  menuClassName
}: {
  onStart: StartLead | null
  /** Lifts the account list over a modal surface such as the onboarding. */
  menuClassName?: string
}): React.JSX.Element {
  const { start, labelOf, launch } = useLeadStart(onStart)
  const preselectedRef = useRef<HTMLDivElement | null>(null)
  const label = translate('teamSidebar.noLead.start', 'Start lead')
  if (start.kind === 'pick') {
    return (
      <DropdownMenu
        onOpenChange={(open) => {
          // Why: Enter must start the preselected account, so it takes the focus once the list draws.
          if (open) {
            requestAnimationFrame(() => preselectedRef.current?.focus())
          }
        }}
      >
        <DropdownMenuTrigger asChild>
          <Button type="button" size="xs" disabled={!onStart} data-team-start-lead="pick">
            {label}
            <ChevronDown aria-hidden="true" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent
          align="start"
          className={cn('w-max min-w-56 max-w-[min(20rem,calc(100vw-16px))] p-1', menuClassName)}
        >
          <AccountItems
            rows={start.rows}
            preselectedId={start.preselectedId}
            labelOf={labelOf}
            onPick={launch}
            preselectedRef={preselectedRef}
          />
        </DropdownMenuContent>
      </DropdownMenu>
    )
  }
  const account = directAccountText(start, labelOf)
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Button
        type="button"
        size="xs"
        data-team-start-lead="direct"
        title={account ?? undefined}
        disabled={!onStart || start.kind === 'blocked'}
        onClick={() => launch(start.kind === 'direct' ? start.accountId : null)}
      >
        {label}
      </Button>
      {account ? (
        <span
          data-team-start-lead-on=""
          className="min-w-0 truncate text-[11px] text-muted-foreground"
        >
          {account}
        </span>
      ) : null}
    </span>
  )
}

/** Start the lead in the Team + menu: a submenu of accounts with several, else one item that names it. */
export function TeamStartLeadMenuItem({
  onStart,
  className,
  iconClassName
}: {
  onStart: StartLead | null
  className: string
  iconClassName: string
}): React.JSX.Element {
  const { start, labelOf, launch } = useLeadStart(onStart)
  const preselectedRef = useRef<HTMLDivElement | null>(null)
  const label = translate('teamPanel.firstRun.startLead', 'Start the lead')
  if (start.kind === 'pick') {
    return (
      <DropdownMenuSub>
        <DropdownMenuSubTrigger
          className={className}
          data-team-sidebar-start-lead=""
          disabled={!onStart}
        >
          <Crown className={iconClassName} />
          {label}
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="w-max min-w-56 max-w-[min(20rem,calc(100vw-16px))]">
          <AccountItems
            rows={start.rows}
            preselectedId={start.preselectedId}
            labelOf={labelOf}
            onPick={launch}
            preselectedRef={preselectedRef}
          />
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    )
  }
  const account = directAccountText(start, labelOf)
  return (
    <DropdownMenuItem
      className={`items-start ${className}`}
      data-team-sidebar-start-lead=""
      disabled={!onStart || start.kind === 'blocked'}
      onSelect={() => launch(start.kind === 'direct' ? start.accountId : null)}
    >
      <Crown className={`mt-0.5 ${iconClassName}`} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span>{label}</span>
        {account ? (
          <span
            data-team-start-lead-on=""
            className="truncate text-[11px] font-normal text-muted-foreground"
          >
            {account}
          </span>
        ) : null}
      </span>
    </DropdownMenuItem>
  )
}
