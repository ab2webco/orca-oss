import React from 'react'
import { Check, Plus } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { useAppStore } from '@/store'
import { leadAccountQuotaText } from '@/components/team-sidebar/team-start-lead'
import type { GuidedAccount } from './onboarding-guided-sources'

/** The account picker: every Orca account with its quota, the lead's preselected. */
export function AccountAnswer({ account }: { account: GuidedAccount }): React.JSX.Element {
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

export function AddAnotherProject(): React.JSX.Element {
  return (
    <Button variant="ghost" size="sm" onClick={() => useAppStore.getState().openModal('add-repo')}>
      {translate('onboarding.project.another', 'Add another')}
    </Button>
  )
}

export function AddAccount({ onAdd }: { onAdd: () => void }): React.JSX.Element {
  return (
    <Button variant="outline" size="sm" onClick={onAdd}>
      <Plus aria-hidden />
      {translate('onboarding.account.add', 'Add account')}
    </Button>
  )
}

export function ConnectTracker({ onConnect }: { onConnect: () => void }): React.JSX.Element {
  return (
    <Button variant="ghost" size="sm" onClick={onConnect}>
      {translate('onboarding.tracker.add', 'Connect one')}
    </Button>
  )
}
