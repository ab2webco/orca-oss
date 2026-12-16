import type React from 'react'
import { cn } from '@/lib/utils'

type SettingsGroupProps = {
  title?: React.ReactNode
  description?: React.ReactNode
  action?: React.ReactNode
  children?: React.ReactNode
  className?: string
  bodyClassName?: string
  /** Anchors the card, the element "Choose per agent" and search land on. */
  id?: string
}

// Upstream 1.4.309's settings card: the title sits outside so each group's start and end read at a glance.
export function SettingsGroup({
  id,
  title,
  description,
  action,
  children,
  className,
  bodyClassName
}: SettingsGroupProps): React.JSX.Element {
  return (
    <section data-settings-group="" className={cn('space-y-3', className)}>
      {title ? (
        <div className="flex items-end justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h3 data-settings-group-heading="" className="text-settings-heading font-semibold">
              {title}
            </h3>
            {description ? (
              <p className="text-xs text-muted-foreground wrap-break-word">{description}</p>
            ) : null}
          </div>
          {action ? <div className="shrink-0">{action}</div> : null}
        </div>
      ) : null}
      <div
        id={id}
        tabIndex={id ? -1 : undefined}
        data-settings-group-card=""
        className={cn(
          'overflow-hidden rounded-xl border border-border bg-card px-5 shadow-xs outline-none',
          bodyClassName
        )}
      >
        <div data-settings-group-body="" className="divide-y divide-border">
          {children}
        </div>
      </div>
    </section>
  )
}
