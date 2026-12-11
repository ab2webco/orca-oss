import React, { useCallback, useRef } from 'react'
import { FolderPlus, Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/store'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipTrigger, TooltipContent } from '@/components/ui/tooltip'
import SidebarWorkspaceOptionsMenu from './SidebarWorkspaceOptionsMenu'
import SidebarProjectOrderMenu from './SidebarProjectOrderMenu'
import { ScrollToCurrentWorkspaceToolbarButton } from './ScrollToCurrentWorkspaceToolbarButton'
import { WorkspaceBoardButton } from './WorkspaceBoardButton'
import { useShortcutLabel } from '@/hooks/useShortcutLabel'
import { openWorkspaceCreationComposerWithTourHandoff } from '../contextual-tours/workspace-creation-tour-handoff'
import { translate } from '@/i18n/i18n'

type SidebarHeaderProps = {
  onWorkspaceBoardMenuOpenChange: (open: boolean) => void
  workspaceBoardOpen: boolean
  workspaceBoardDragPreviewOpen: boolean
  onWorkspaceBoardToggle: () => void
}

const SidebarHeader = React.memo(function SidebarHeader({
  onWorkspaceBoardMenuOpenChange,
  workspaceBoardOpen,
  workspaceBoardDragPreviewOpen,
  onWorkspaceBoardToggle
}: SidebarHeaderProps) {
  // Why: this memo boundary needs its own language subscription to retitle the list (ORCA-1131).
  useTranslation()
  const openModal = useAppStore((s) => s.openModal)
  const newWorktreeShortcutLabel = useShortcutLabel('workspace.create')
  const groupBy = useAppStore((s) => s.groupBy)
  const canCreateWorkspace = useAppStore((s) => s.repos.length > 0)
  const sidebarTitle =
    groupBy === 'repo'
      ? translate('auto.components.sidebar.SidebarHeader.projects', 'Projects')
      : translate('auto.components.sidebar.SidebarHeader.workspaces', 'Workspaces')
  // Why both: when one menu opens as the other closes, the board must hear "a menu is open".
  const openMenus = useRef({ options: false, order: false })
  const reportMenuOpen = useCallback(
    (menu: 'options' | 'order', open: boolean) => {
      openMenus.current[menu] = open
      onWorkspaceBoardMenuOpenChange(openMenus.current.options || openMenus.current.order)
    },
    [onWorkspaceBoardMenuOpenChange]
  )
  const onOptionsMenuOpenChange = useCallback(
    (open: boolean) => reportMenuOpen('options', open),
    [reportMenuOpen]
  )
  const onOrderMenuOpenChange = useCallback(
    (open: boolean) => reportMenuOpen('order', open),
    [reportMenuOpen]
  )

  return (
    // Why wrap: at the panel's narrowest the six controls drop under the title instead of covering it.
    <div
      data-sidebar-list-header=""
      className="mt-2 flex min-h-8 flex-wrap items-center justify-between gap-x-2 px-2"
    >
      <div className="flex shrink-0 items-center gap-1">
        <span
          className="pl-2 pr-0.5 text-xs font-semibold text-muted-foreground/80 select-none"
          data-sidebar-section-title={groupBy === 'repo' ? 'projects' : 'workspaces'}
        >
          {sidebarTitle}
        </span>
      </div>
      <div className="ml-auto flex h-8 shrink-0 items-center gap-1.5">
        {/* Why gated: project order only has a visible effect when grouping by project. */}
        {groupBy === 'repo' && <SidebarProjectOrderMenu onMenuOpenChange={onOrderMenuOpenChange} />}
        <SidebarWorkspaceOptionsMenu
          preserveWorkspaceBoardOpen
          onMenuOpenChange={onOptionsMenuOpenChange}
        />
        {/* Why here: the list's own controls live in its header; the old footer strip is gone (ORCA-1652). */}
        <ScrollToCurrentWorkspaceToolbarButton />
        <WorkspaceBoardButton
          open={workspaceBoardOpen}
          preview={workspaceBoardDragPreviewOpen}
          onToggle={onWorkspaceBoardToggle}
        />

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-xs"
              className="text-muted-foreground"
              aria-label={translate(
                'auto.components.sidebar.SidebarHeader.25a95899c9',
                'Add Project'
              )}
              onClick={() => openModal('add-repo')}
            >
              <FolderPlus className="size-3.5" strokeWidth={2.25} />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={6}>
            {translate('auto.components.sidebar.SidebarHeader.25a95899c9', 'Add Project')}
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={() => {
                if (!canCreateWorkspace) {
                  return
                }
                // Why: the parallel-work tour must click the real sidebar
                // control so it can hand off to the workspace-creation tour.
                openWorkspaceCreationComposerWithTourHandoff()
              }}
              aria-label={translate(
                'auto.components.sidebar.SidebarHeader.92154beb7e',
                'New workspace'
              )}
              disabled={!canCreateWorkspace}
              data-contextual-tour-target="workspace-create-control"
            >
              <Plus className="size-3.5" strokeWidth={2.25} />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={6}>
            {canCreateWorkspace
              ? translate(
                  'auto.components.sidebar.SidebarHeader.ca6f729da2',
                  'New workspace ({{value0}})',
                  { value0: newWorktreeShortcutLabel }
                )
              : translate(
                  'auto.components.sidebar.SidebarHeader.5c9c7c16aa',
                  'Add a project to create workspaces'
                )}
          </TooltipContent>
        </Tooltip>
      </div>
    </div>
  )
})

export default SidebarHeader
