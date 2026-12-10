import React from 'react'
import { Kanban } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import { ScrollToCurrentWorkspaceToolbarButton } from './ScrollToCurrentWorkspaceToolbarButton'
import { useElementUncovered } from './use-element-uncovered'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { cn } from '@/lib/utils'
import { hasFeatureInteraction } from '../../../../shared/feature-interactions'

const WORKSPACE_BOARD_MOVED_HINT_STORAGE_KEY = 'orca.workspaceBoardMovedHintSeen.v1'
const WORKSPACE_BOARD_MOVED_HINT_DURATION_MS = 12000

type SidebarToolbarProps = {
  workspaceBoardOpen: boolean
  workspaceBoardDragPreviewOpen?: boolean
  onWorkspaceBoardToggle: () => void
  /** Reveal scrolls the workspace list, so the Team view leaves it out. */
  showRevealButton?: boolean
}

const SidebarToolbar = React.memo(function SidebarToolbar({
  workspaceBoardOpen,
  workspaceBoardDragPreviewOpen = false,
  onWorkspaceBoardToggle,
  showRevealButton = true
}: SidebarToolbarProps) {
  // Why: this memo boundary needs its own language subscription, while
  // translate() preserves Orca's pseudo-localization behavior. Without it the
  // toolbar (and the ScrollToCurrentWorkspaceToolbarButton it renders) keeps
  // whatever language was active at boot — English, since the persisted locale
  // is applied asynchronously after the lazy catalog loads.
  useTranslation()
  const [workspaceBoardMovedHintOpen, setWorkspaceBoardMovedHintOpen] = React.useState(false)
  const movedHintEligibleRef = React.useRef<boolean | null>(null)
  const [boardTrigger, setBoardTrigger] = React.useState<HTMLButtonElement | null>(null)
  const rightSidebarOpen = useAppStore((state) => state.rightSidebarOpen)
  // Why: a narrow window draws the right panel over this button; a hint pointing at it would cover the panel.
  // Re-read when the panel opens so the hint is gone in the frame the drawer appears (ORCA-1220).
  const boardTriggerSeen = useElementUncovered(
    boardTrigger,
    workspaceBoardMovedHintOpen,
    rightSidebarOpen
  )
  const sidebar = boardTrigger?.closest<HTMLElement>('[data-worktree-sidebar-root]') ?? null
  const persistedUIReady = useAppStore((state) => state.persistedUIReady)
  const hasUsedWorkspaceBoard = useAppStore((state) =>
    hasFeatureInteraction(state.featureInteractions, 'workspace-board')
  )

  React.useEffect(() => {
    if (!persistedUIReady) {
      return
    }
    // Why: only users who had already opened the old board location should
    // see the relocation hint; first-time users should not become eligible.
    if (movedHintEligibleRef.current === null) {
      movedHintEligibleRef.current = hasUsedWorkspaceBoard
    }
    if (!movedHintEligibleRef.current) {
      return
    }
    try {
      if (window.localStorage.getItem(WORKSPACE_BOARD_MOVED_HINT_STORAGE_KEY) === 'true') {
        return
      }
      window.localStorage.setItem(WORKSPACE_BOARD_MOVED_HINT_STORAGE_KEY, 'true')
    } catch {
      return
    }

    setWorkspaceBoardMovedHintOpen(true)
    const timeoutId = window.setTimeout(() => {
      setWorkspaceBoardMovedHintOpen(false)
    }, WORKSPACE_BOARD_MOVED_HINT_DURATION_MS)
    return () => window.clearTimeout(timeoutId)
  }, [hasUsedWorkspaceBoard, persistedUIReady])

  const handleWorkspaceBoardClick = (): void => {
    setWorkspaceBoardMovedHintOpen(false)
    onWorkspaceBoardToggle()
  }

  return (
    <div className="mt-auto shrink-0">
      {/* Why only the right cluster: Settings and Help moved to the rail's foot. */}
      <div className="flex items-center justify-end border-t border-worktree-sidebar-border px-2 py-1.5">
        <div className="flex items-center gap-1">
          {showRevealButton ? <ScrollToCurrentWorkspaceToolbarButton /> : null}
          <Tooltip open={workspaceBoardMovedHintOpen ? boardTriggerSeen : undefined}>
            <TooltipTrigger asChild>
              <Button
                ref={setBoardTrigger}
                // Why: previewing the board from a card drag lights up the
                // trigger so it's clear the drag is another way to open it.
                variant={
                  workspaceBoardOpen || workspaceBoardDragPreviewOpen ? 'secondary' : 'ghost'
                }
                size="icon-xs"
                type="button"
                aria-label={translate(
                  'auto.components.sidebar.SidebarToolbar.49f62c5665',
                  'Workspace board'
                )}
                aria-pressed={workspaceBoardOpen}
                data-workspace-board-trigger=""
                data-workspace-board-preview={workspaceBoardDragPreviewOpen ? 'true' : undefined}
                onClick={handleWorkspaceBoardClick}
                className="text-muted-foreground"
              >
                <Kanban className="size-3.5" />
              </Button>
            </TooltipTrigger>
            {/* Why bounded by the sidebar: wider, the Spanish hint was cut at a 320 px window's edge and lay over the Team dock. */}
            <TooltipContent
              side="top"
              sideOffset={4}
              collisionPadding={8}
              collisionBoundary={sidebar}
              // Why hidden on close: a fading hint would still lie over the drawer and take its Escape.
              // Why cn: Tailwind does not extract a class glued to a template `${`, so the cap went missing (ORCA-1256).
              className={cn(
                'max-w-(--radix-tooltip-content-available-width)',
                workspaceBoardMovedHintOpen && 'data-[state=closed]:hidden'
              )}
            >
              {workspaceBoardMovedHintOpen
                ? translate(
                    'auto.components.sidebar.SidebarToolbar.87d0064026',
                    'Workspace board moved to the bottom bar'
                  )
                : workspaceBoardOpen
                  ? translate(
                      'auto.components.sidebar.SidebarToolbar.a30e34eb5c',
                      'Close workspace board'
                    )
                  : translate(
                      'auto.components.sidebar.SidebarToolbar.49f62c5665',
                      'Workspace board'
                    )}
            </TooltipContent>
          </Tooltip>
        </div>
      </div>
    </div>
  )
})

export default SidebarToolbar
