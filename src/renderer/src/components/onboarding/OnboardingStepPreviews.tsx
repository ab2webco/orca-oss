import React from 'react'
import { Bot, File, Folder, FolderGit2, KeyRound, ListTodo } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { Skeleton } from '@/components/ui/skeleton'
import { statusToneBgClass, statusToneTextClass, type StatusTone } from '@/components/status-tone'
import type { OnboardingCheck } from './onboarding-checks'
import type { AccountQuota, ProjectTree, TrackerColumns } from './onboarding-preview-sources'

/** The right column: what the step sets up, drawn from live data (ORCA-1652). */
function PreviewFrame({
  id,
  icon: Icon,
  title,
  children
}: {
  id: string
  icon: React.ComponentType<{ className?: string }>
  title: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div
      data-onboarding-preview={id}
      className="flex min-h-0 flex-col overflow-hidden rounded-lg border border-border bg-muted/30"
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-border px-4 py-2.5 text-xs font-medium text-muted-foreground">
        <Icon className="size-3.5" />
        <span className="truncate">{title}</span>
      </div>
      <div className="scrollbar-sleek min-h-0 flex-1 overflow-y-auto p-4">{children}</div>
    </div>
  )
}

function Muted({ children }: { children: React.ReactNode }): React.JSX.Element {
  return <p className="text-sm text-muted-foreground">{children}</p>
}

export function ProjectPreview({ tree }: { tree: ProjectTree }): React.JSX.Element {
  return (
    <PreviewFrame
      id="project"
      icon={FolderGit2}
      title={tree.name ?? translate('onboarding.preview.project', 'Your project')}
    >
      {tree.name === null ? (
        <Muted>
          {translate('onboarding.preview.projectEmpty', 'Your project’s files show here.')}
        </Muted>
      ) : tree.entries === null ? (
        <div className="flex flex-col gap-2">
          {[0, 1, 2, 3].map((one) => (
            <Skeleton key={one} className="h-4 w-2/3" />
          ))}
        </div>
      ) : (
        <ul className="flex flex-col gap-1.5 font-mono text-[13px]">
          {tree.entries.map((entry) => (
            <li key={entry.name} className="flex items-center gap-2 truncate">
              {entry.isDirectory ? (
                <Folder className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              ) : (
                <File className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
              )}
              <span className="truncate">{entry.name}</span>
            </li>
          ))}
        </ul>
      )}
    </PreviewFrame>
  )
}

function quotaTone(percent: number): StatusTone {
  return percent >= 90 ? 'attention' : percent >= 70 ? 'warning' : 'success'
}

function QuotaBar({ label, percent }: { label: string; percent: number | null }) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-muted-foreground">{label}</span>
        <span className="tabular-nums">
          {percent === null
            ? translate('onboarding.preview.noReading', 'No reading')
            : translate('onboarding.preview.used', '{{value}}% used', {
                value: Math.round(percent)
              })}
        </span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div
          className={cn(
            'h-full rounded-full transition-[width]',
            percent === null ? 'bg-transparent' : statusToneBgClass(quotaTone(percent))
          )}
          style={{ width: `${Math.min(100, Math.max(0, percent ?? 0))}%` }}
        />
      </div>
    </div>
  )
}

export function AccountPreview({
  name,
  quota
}: {
  name: string
  quota: AccountQuota | null
}): React.JSX.Element {
  return (
    <PreviewFrame
      id="account"
      icon={KeyRound}
      title={translate('onboarding.preview.account', 'Lead account')}
    >
      <div className="flex flex-col gap-4">
        <div className="truncate text-sm font-medium">{name}</div>
        <QuotaBar
          label={translate('onboarding.preview.session', '5-hour window')}
          percent={quota?.session ?? null}
        />
        <QuotaBar
          label={translate('onboarding.preview.weekly', '7-day window')}
          percent={quota?.weekly ?? null}
        />
      </div>
    </PreviewFrame>
  )
}

export function TrackerPreview({
  providerName,
  project,
  columns
}: {
  providerName: string | null
  project: string | null
  columns: TrackerColumns
}): React.JSX.Element {
  const title = providerName
    ? [providerName, project].filter(Boolean).join(' · ')
    : translate('onboarding.preview.tracker', 'Tracker')
  return (
    <PreviewFrame id="tracker" icon={ListTodo} title={title}>
      {providerName === null ? (
        <Muted>
          {translate(
            'onboarding.preview.trackerNone',
            'No tracker: you tell the lead what to work on, and it opens one member per task.'
          )}
        </Muted>
      ) : columns.kind === 'reading' ? (
        <div className="flex gap-2">
          {[0, 1, 2].map((one) => (
            <Skeleton key={one} className="h-24 flex-1" />
          ))}
        </div>
      ) : columns.kind === 'read' ? (
        <div className="flex gap-2 overflow-x-auto pb-1">
          {columns.columns.map((column) => (
            <div
              key={column.id}
              data-onboarding-preview-column=""
              className="flex h-24 w-28 shrink-0 flex-col gap-2 rounded-md border border-border bg-background p-2"
            >
              <span className="flex items-center gap-1.5 truncate text-xs font-medium">
                <span
                  className="size-2 shrink-0 rounded-full bg-muted-foreground"
                  style={column.color ? { backgroundColor: column.color } : undefined}
                  aria-hidden
                />
                <span className="truncate">{column.name}</span>
              </span>
            </div>
          ))}
        </div>
      ) : (
        <Muted>
          {translate(
            'onboarding.preview.trackerLinked',
            'The lead reads its work from {{name}} and moves each ticket as members finish.',
            { name: providerName }
          )}
        </Muted>
      )}
    </PreviewFrame>
  )
}

function leadStatusOf(check: OnboardingCheck): { tone: StatusTone; text: string } {
  switch (check.kind) {
    case 'ok':
      return { tone: 'success', text: translate('onboarding.preview.leadRunning', 'Running') }
    case 'checking':
      return { tone: 'info', text: translate('onboarding.preview.leadStarting', 'Starting…') }
    case 'fail':
      return {
        tone: 'attention',
        text: translate('onboarding.preview.leadStopped', 'Did not start')
      }
    case 'todo':
    case 'unknown':
      return { tone: 'idle', text: translate('onboarding.preview.leadIdle', 'Not started') }
  }
}

export function LeadPreview({ check }: { check: OnboardingCheck }): React.JSX.Element {
  const status = leadStatusOf(check)
  return (
    <PreviewFrame id="lead" icon={Bot} title={translate('onboarding.preview.team', 'Team')}>
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-3 rounded-md border border-border bg-background px-3 py-2.5">
          <span className="relative flex size-7 items-center justify-center rounded-full bg-muted">
            <Bot className="size-4 text-muted-foreground" aria-hidden />
            <span
              className={cn(
                'absolute -right-0.5 -bottom-0.5 size-2.5 rounded-full ring-2 ring-background',
                statusToneBgClass(status.tone),
                check.kind === 'checking' && 'animate-pulse'
              )}
            />
          </span>
          <span className="flex min-w-0 flex-col">
            <span className="text-sm font-medium">
              {translate('onboarding.lead.label', 'Lead')}
            </span>
            <span
              data-onboarding-preview-lead={check.kind}
              className={cn('text-xs', statusToneTextClass(status.tone))}
            >
              {status.text}
            </span>
          </span>
        </div>
        <Muted>
          {translate(
            'onboarding.preview.members',
            'Members show here as the lead launches them, one per task.'
          )}
        </Muted>
      </div>
    </PreviewFrame>
  )
}
