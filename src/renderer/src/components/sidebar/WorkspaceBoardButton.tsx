import React from 'react'
import { Kanban } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useOptionalShortcutLabel } from '@/hooks/useShortcutLabel'
import { translate } from '@/i18n/i18n'

/** The Workspace board's one control, in the Workspaces header (ORCA-1652). */
export function WorkspaceBoardButton({
  open,
  preview,
  onToggle
}: {
  open: boolean
  /** A dragged card is previewing the board: lit so the drag reads as another way to open it. */
  preview: boolean
  onToggle: () => void
}): React.JSX.Element {
  const shortcut = useOptionalShortcutLabel('workspace.openBoard')
  const label = translate('auto.components.sidebar.SidebarToolbar.49f62c5665', 'Workspace board')
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant={open || preview ? 'secondary' : 'ghost'}
          size="icon-xs"
          type="button"
          aria-label={label}
          aria-pressed={open}
          data-workspace-board-trigger=""
          data-workspace-board-preview={preview ? 'true' : undefined}
          onClick={onToggle}
          className="text-muted-foreground"
        >
          <Kanban className="size-3.5" strokeWidth={2.25} />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        {open
          ? translate('auto.components.sidebar.SidebarToolbar.a30e34eb5c', 'Close workspace board')
          : label}
        {shortcut ? (
          <span data-workspace-board-shortcut="" className="ml-1.5 opacity-70">
            {shortcut}
          </span>
        ) : null}
      </TooltipContent>
    </Tooltip>
  )
}
