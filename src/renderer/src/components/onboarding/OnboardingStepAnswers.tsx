import React from 'react'
import { Check, FolderGit2, Plus } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/store'
import { leadAccountQuotaText } from '@/components/team-sidebar/team-start-lead'
import type { GuidedAccount, GuidedLead } from './onboarding-guided-sources'

/** The prefilled answer: what Orca detected, which the person keeps or changes. */
function AnswerCard({ children }: { children: React.ReactNode }): React.JSX.Element {
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border bg-background px-4 py-3">
      {children}
    </div>
  )
}

export function ProjectAnswer({ name }: { name: string | null }): React.JSX.Element | null {
  if (name === null) {
    return null
  }
  return (
    <AnswerCard>
      <FolderGit2 className="size-4 shrink-0 text-muted-foreground" aria-hidden />
      <span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
      <Button
        variant="ghost"
        size="sm"
        onClick={() => useAppStore.getState().openModal('add-repo')}
      >
        {translate('onboarding.project.another', 'Add another')}
      </Button>
    </AnswerCard>
  )
}

/** The account picker: every Orca account with its quota, the lead's preselected. */
export function AccountAnswer({ account }: { account: GuidedAccount }): React.JSX.Element {
  if (!account.local) {
    return (
      <AnswerCard>
        <span className="text-sm text-muted-foreground">
          {translate(
            'onboarding.account.remote',
            'This project runs on another machine; its lead uses that machine’s Claude login.'
          )}
        </span>
      </AnswerCard>
    )
  }
  if (account.rows.length === 0) {
    return (
      <AnswerCard>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium">{account.labelOf(null)}</span>
          <span className="text-xs text-muted-foreground">
            {translate(
              'onboarding.account.systemOnly',
              'The Claude login on this computer. Add accounts to spread the work by quota.'
            )}
          </span>
        </span>
        <Button variant="outline" size="sm" onClick={account.fix}>
          <Plus aria-hidden />
          {translate('onboarding.account.add', 'Add account')}
        </Button>
      </AnswerCard>
    )
  }
  return (
    <div
      role="radiogroup"
      aria-label={translate('onboarding.account.label', 'Agent account')}
      data-onboarding-account-picker=""
      className="flex flex-col overflow-hidden rounded-lg border border-border bg-background"
    >
      {account.rows.map((row) => {
        const selected = row.id === account.selectedId
        return (
          <button
            key={row.id}
            type="button"
            role="radio"
            aria-checked={selected}
            disabled={row.disabled !== null}
            data-onboarding-account={row.id}
            onClick={() => account.select(row.id)}
            className={cn(
              'flex items-center gap-3 border-b border-border px-4 py-2.5 text-left last:border-b-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50',
              selected ? 'bg-accent' : 'hover:bg-accent/60'
            )}
          >
            <span
              className={cn(
                'flex size-4 shrink-0 items-center justify-center rounded-full border border-border',
                selected && 'border-primary bg-primary text-primary-foreground'
              )}
            >
              {selected ? <Check className="size-3" aria-hidden /> : null}
            </span>
            <span className="min-w-0 flex-1 truncate text-sm">{row.email}</span>
            <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
              {leadAccountQuotaText(row)}
            </span>
          </button>
        )
      })}
      <button
        type="button"
        onClick={account.fix}
        className="flex items-center gap-2 px-4 py-2 text-left text-xs text-muted-foreground hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <Plus className="size-3.5" aria-hidden />
        {translate('onboarding.account.add', 'Add account')}
      </button>
    </div>
  )
}

export function TrackerAnswer({
  providerName,
  project,
  onConnect
}: {
  providerName: string | null
  project: string | null
  onConnect: () => void
}): React.JSX.Element {
  return (
    <AnswerCard>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium">
          {providerName ?? translate('onboarding.tracker.noneName', 'No tracker')}
        </span>
        {project ? <span className="truncate text-xs text-muted-foreground">{project}</span> : null}
      </span>
      {providerName === null ? (
        <Button variant="ghost" size="sm" onClick={onConnect}>
          {translate('onboarding.tracker.add', 'Connect one')}
        </Button>
      ) : null}
    </AnswerCard>
  )
}

export function LeadAnswer({
  lead,
  accountName,
  onStart
}: {
  lead: GuidedLead
  accountName: string | null
  onStart: () => void
}): React.JSX.Element {
  const idle = lead.check.kind === 'todo'
  return (
    <AnswerCard>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-sm font-medium">{translate('onboarding.lead.label', 'Lead')}</span>
        {accountName ? (
          <span className="truncate text-xs text-muted-foreground">
            {translate('onboarding.lead.on', 'On {{account}}', { account: accountName })}
          </span>
        ) : null}
      </span>
      {idle && lead.start ? (
        <Button data-onboarding-start-lead="" size="sm" onClick={onStart}>
          {translate('onboarding.lead.start', 'Start lead')}
        </Button>
      ) : null}
    </AnswerCard>
  )
}
