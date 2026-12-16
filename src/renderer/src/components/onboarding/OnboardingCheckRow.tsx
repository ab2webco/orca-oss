import React from 'react'
import { Check, CircleDashed, CircleHelp, Loader2, X } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { statusToneTextClass, type StatusTone } from '@/components/status-tone'
import type { OnboardingCheck, OnboardingFailReason } from './onboarding-checks'

function reasonText(reason: OnboardingFailReason): string {
  switch (reason) {
    case 'no-project':
      return translate('onboarding.check.reason.noProject', 'No project yet')
    case 'no-workspace':
      return translate('onboarding.check.reason.noWorkspace', 'No workspace open')
    case 'signed-out':
      return translate('onboarding.check.reason.signedOut', 'Signed out')
    case 'limited':
      return translate('onboarding.check.reason.limited', 'Usage limit reached')
    case 'no-usable-account':
      return translate('onboarding.check.reason.noUsableAccount', 'No account can start now')
    case 'tracker-signed-out':
      return translate('onboarding.check.reason.trackerSignedOut', 'Not connected')
    case 'lead-did-not-start':
      return translate('onboarding.check.reason.leadDidNotStart', 'The lead did not start')
    case 'no-git':
      return translate('onboarding.check.reason.noGit', 'Git is not installed')
    case 'no-agent':
      return translate('onboarding.check.reason.noAgent', 'No agent CLI found')
    case 'no-claude':
      return translate('onboarding.check.reason.noClaude', 'Claude Code is not installed')
  }
}

const TONE: Record<OnboardingCheck['kind'], StatusTone> = {
  ok: 'success',
  fail: 'attention',
  unknown: 'warning',
  checking: 'info',
  todo: 'idle'
}

function CheckIcon({ check }: { check: OnboardingCheck }): React.JSX.Element {
  const className = cn('size-4 shrink-0', statusToneTextClass(TONE[check.kind]))
  switch (check.kind) {
    case 'ok':
      return <Check className={className} aria-hidden />
    case 'fail':
      return <X className={className} aria-hidden />
    case 'unknown':
      return <CircleHelp className={className} aria-hidden />
    case 'checking':
      return <Loader2 className={cn(className, 'animate-spin')} aria-hidden />
    case 'todo':
      return <CircleDashed className={className} aria-hidden />
  }
}

function stateText(check: OnboardingCheck, okText: string): string | null {
  switch (check.kind) {
    case 'ok':
      return okText
    case 'fail':
      return reasonText(check.reason)
    case 'unknown':
      return translate('onboarding.check.unknown', "Couldn't check")
    case 'checking':
      return translate('onboarding.check.checking', 'Checking…')
    case 'todo':
      return null
  }
}

/** One live requirement: its state, and on red its fix and Reintentar (ORCA-1652). */
export function OnboardingCheckRow({
  id,
  label,
  check,
  okText,
  fixLabel,
  onFix,
  action,
  trailing,
  todoText,
  onRetry
}: {
  id: string
  label: string
  check: OnboardingCheck
  okText: string
  /** The action that clears a red row, or takes a `todo` one; none when the row has none. */
  fixLabel?: string
  onFix?: () => void
  /** A control of its own in place of the fix button, such as Start lead with its account picker. */
  action?: React.ReactNode
  /** A control the row keeps in every state, such as Add another beside a green project. */
  trailing?: React.ReactNode
  /** The second line while nothing is done yet, such as the account the lead will start on. */
  todoText?: string
  onRetry?: () => void
}): React.JSX.Element {
  const text = stateText(check, okText) ?? todoText ?? null
  const actionable = check.kind === 'fail' || check.kind === 'todo'
  const showsFix = actionable && !action && fixLabel && onFix
  const showsRetry = (check.kind === 'fail' || check.kind === 'unknown') && onRetry
  return (
    <div
      data-onboarding-check={id}
      data-onboarding-check-state={check.kind}
      className="flex min-h-10 items-center gap-3 rounded-md border border-border px-3 py-2"
    >
      <CheckIcon check={check} />
      <div className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-sm font-medium text-foreground">{label}</span>
        {text ? (
          <span
            className={cn(
              'truncate text-xs',
              check.kind === 'ok' ? 'text-muted-foreground' : statusToneTextClass(TONE[check.kind])
            )}
          >
            {text}
          </span>
        ) : null}
      </div>
      {showsRetry ? (
        <Button data-onboarding-check-retry="" variant="ghost" size="sm" onClick={onRetry}>
          {translate('onboarding.check.retry', 'Retry')}
        </Button>
      ) : null}
      {actionable && action ? action : null}
      {trailing}
      {showsFix ? (
        <Button
          data-onboarding-check-fix=""
          variant={check.kind === 'todo' ? 'default' : 'outline'}
          size="sm"
          onClick={onFix}
        >
          {fixLabel}
        </Button>
      ) : null}
    </div>
  )
}
