import type { RefObject } from 'react'
import { ChevronDown } from 'lucide-react'
import type { SettingsNavIcon } from '@/lib/settings-navigation-types'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'

type SettingsSidebarSectionToggleProps = {
  buttonRef: RefObject<HTMLButtonElement | null>
  open: boolean
  controlsId: string
  icon?: SettingsNavIcon
  title: string | null
  onToggle: () => void
}

/** Below the sm breakpoint the section list folds behind this row so the page keeps the window (ORCA-762). */
export function SettingsSidebarSectionToggle({
  buttonRef,
  open,
  controlsId,
  icon: Icon,
  title,
  onToggle
}: SettingsSidebarSectionToggleProps): React.JSX.Element {
  const label =
    title ?? translate('auto.components.settings.SettingsSidebar.sectionsFallback', 'Sections')
  return (
    <div className="hidden border-b border-worktree-sidebar-border px-3 py-2 max-sm:block">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={controlsId}
        aria-label={translate(
          'auto.components.settings.SettingsSidebar.sectionsToggle',
          'Settings sections, {{value0}}',
          { value0: label }
        )}
        onClick={onToggle}
        className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-left text-[13px] font-medium text-worktree-sidebar-foreground outline-none transition-colors duration-150 hover:bg-worktree-sidebar-accent/60 focus-visible:ring-[3px] focus-visible:ring-worktree-sidebar-ring/50"
      >
        {Icon ? <Icon className="size-4 shrink-0" /> : null}
        <span className="min-w-0 flex-1 truncate">{label}</span>
        <ChevronDown
          className={cn(
            'size-4 shrink-0 text-muted-foreground transition-transform duration-150',
            open && 'rotate-180'
          )}
        />
      </button>
    </div>
  )
}
