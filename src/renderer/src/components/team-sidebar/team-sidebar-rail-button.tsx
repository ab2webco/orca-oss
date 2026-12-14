import React from 'react'
import type { LucideProps } from 'lucide-react'
import { cn } from '@/lib/utils'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ShortcutKeyCombo } from '@/components/ShortcutKeyCombo'
import type { ShortcutKeyComboDetails } from '@/hooks/useShortcutLabel'

// Why foreground/10, not the accent: the accent sits almost on the sidebar fill, so the active item read as stuck.
export function railButtonClassName(active: boolean): string {
  return cn(
    'relative grid size-7 place-items-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-worktree-sidebar-ring',
    active
      ? 'bg-worktree-sidebar-foreground/10 text-worktree-sidebar-foreground'
      : 'text-worktree-sidebar-foreground/60 hover:bg-worktree-sidebar-foreground/5 hover:text-worktree-sidebar-foreground'
  )
}

export const RAIL_ICON_CLASS = 'size-[18px]'
export const RAIL_ICON_STROKE = 1.5

/** A count or a dot on a rail icon's corner; null draws nothing. */
export function RailBadge({
  count,
  tone
}: {
  count: number | 'dot' | null
  tone: 'attention' | 'neutral'
}): React.JSX.Element | null {
  if (count === null || count === 0) {
    return null
  }
  return (
    <span
      data-team-rail-badge={tone}
      className={cn(
        'pointer-events-none absolute -right-1 -top-1 grid min-w-3.5 place-items-center rounded-full px-1 text-[9px] font-semibold leading-3.5 tabular-nums',
        count === 'dot' && 'size-2 min-w-0 px-0',
        tone === 'attention' ? 'bg-destructive text-white' : 'bg-primary text-primary-foreground'
      )}
    >
      {count === 'dot' ? null : count > 9 ? '9+' : count}
    </span>
  )
}

export const RailButton = React.forwardRef<
  HTMLButtonElement,
  {
    icon: React.ComponentType<LucideProps>
    label: string
    active: boolean
    id: string
    badge?: React.ReactNode
    /** Its keyboard shortcut, shown after the label in the tooltip. */
    shortcut?: ShortcutKeyComboDetails | null
  } & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'id'>
>(function RailButton({ icon: Icon, label, active, id, badge, shortcut, className, ...rest }, ref) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          ref={ref}
          type="button"
          data-team-rail={id}
          aria-current={active ? 'page' : undefined}
          {...rest}
          aria-label={rest['aria-label'] ?? label}
          className={cn(railButtonClassName(active), className)}
        >
          <Icon className={RAIL_ICON_CLASS} strokeWidth={RAIL_ICON_STROKE} />
          {badge}
        </button>
      </TooltipTrigger>
      <TooltipContent side="right" sideOffset={6}>
        {label}
        {shortcut ? (
          <ShortcutKeyCombo
            keys={shortcut.keys}
            doubleTap={shortcut.doubleTap}
            className="ml-2"
            keyCapClassName="min-w-5 px-1 py-0"
          />
        ) : null}
      </TooltipContent>
    </Tooltip>
  )
})
