import React from 'react'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { ShortcutKeyCombo } from '@/components/ShortcutKeyCombo'
import { useShortcutKeyComboDetails } from '@/hooks/useShortcutLabel'
import type { KeybindingActionId } from '../../../../shared/keybindings'

/** One icon in the + menu's create row. */
export type NewTabCreateIconRowItem = {
  id: string
  label: string
  icon: React.ReactNode
  /** The binding the tooltip shows as key chips, as the sidebar's icon tooltips do. */
  actionId?: KeybindingActionId
  /** A second line under the label, e.g. why the emulator icon goes to an existing tab. */
  hint?: string
  onSelect: () => void
}

const ICON_BUTTON =
  'size-8 shrink-0 justify-center rounded-[7px] p-0 text-muted-foreground focus:text-foreground'

function moveAlongRow(event: React.KeyboardEvent<HTMLDivElement>): void {
  if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') {
    return
  }
  const icons = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="menuitem"]'))
  const at = icons.indexOf(document.activeElement as HTMLElement)
  const next = icons[at + (event.key === 'ArrowLeft' ? -1 : 1)]
  if (at !== -1 && next) {
    event.preventDefault()
    next.focus()
  }
}

function CreateRowShortcut({
  actionId
}: {
  actionId: KeybindingActionId
}): React.JSX.Element | null {
  const [shortcut] = useShortcutKeyComboDetails(actionId)
  if (!shortcut) {
    return null
  }
  return (
    <ShortcutKeyCombo
      keys={shortcut.keys}
      doubleTap={shortcut.doubleTap}
      className="gap-0.5"
      keyCapClassName="min-w-0 border-background/20 bg-background/10 px-1 py-0 text-[10px] text-background shadow-none"
      separatorClassName="text-[10px] text-background/70"
    />
  )
}

/**
 * The + menu's create actions as one row of icons, like upstream 1.4.304's; each names itself and
 * its shortcut in a tooltip, and ←/→ walk the row as ↑/↓ walk the menu (ORCA-1701).
 * A render function, not a component, so the tab bar's menu rows stay plain elements.
 */
export function renderNewTabCreateIconRow(
  items: readonly NewTabCreateIconRowItem[],
  closeMenu: () => void
): React.JSX.Element {
  return (
    <div className="flex flex-wrap items-center gap-0.5 p-0.5" onKeyDown={moveAlongRow}>
      {items.map((item) => (
        <Tooltip key={item.id}>
          <TooltipTrigger asChild>
            <DropdownMenuItem
              data-new-tab-create-icon={item.id}
              className={ICON_BUTTON}
              onSelect={item.onSelect}
            >
              {item.icon}
              {/* Why a hidden label, not aria-label: e2e and the menu's typeahead find a row by its text. */}
              <span className="sr-only">{item.label}</span>
            </DropdownMenuItem>
          </TooltipTrigger>
          {/* Why: an open tooltip is the top layer and takes Escape, which must still close the menu. */}
          <TooltipContent side="bottom" sideOffset={6} onEscapeKeyDown={closeMenu}>
            <span className="flex items-center gap-1.5">
              {item.label}
              {item.actionId ? <CreateRowShortcut actionId={item.actionId} /> : null}
            </span>
            {item.hint ? <span className="block text-background/70">{item.hint}</span> : null}
          </TooltipContent>
        </Tooltip>
      ))}
    </div>
  )
}
