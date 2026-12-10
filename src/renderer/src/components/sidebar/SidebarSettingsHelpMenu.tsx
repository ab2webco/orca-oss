import React, { useState } from 'react'
import {
  BookOpen,
  CircleUserRound,
  ExternalLink,
  Github,
  Keyboard,
  Loader2,
  MessageSquareText,
  RefreshCw,
  RotateCw,
  School,
  ScrollText,
  Settings2
} from 'lucide-react'
import { toast } from 'sonner'
import logo from '../../../../../resources/logo.svg'
import { useAppStore } from '@/store'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useShortcutKeyDetails } from '@/hooks/useShortcutLabel'
import { ShortcutKeyCombo } from '@/components/ShortcutKeyCombo'
import { showOnboardingFromRenderer } from '../onboarding/show-onboarding-event'
import { SetupGuideProgressRing } from '../setup-guide/SetupGuideProgressRing'
import { useSetupGuideProgress } from '../setup-guide/use-setup-guide-progress'
import { SidebarFeedbackDialog } from './SidebarFeedbackDialog'
import { translate } from '@/i18n/i18n'
import {
  RAIL_ICON_CLASS,
  RAIL_ICON_STROKE,
  railButtonClassName
} from '../team-sidebar/team-sidebar-rail-button'
import { getUpdateCheckClickOptions, getUpdateCheckHint } from '@/lib/update-check-click-options'
import { ORCA_REPOSITORY_URL } from '../../../../shared/orca-repository-url'
import { ORCA_CHANGELOG_URL, ORCA_DOCS_INDEX_URL } from '../../../../shared/orca-docs-urls'

const NO_UPDATE_CHECK_MODIFIERS = {
  altKey: false,
  ctrlKey: false,
  metaKey: false,
  shiftKey: false
}

function openExternalUrl(url: string): void {
  void window.api.shell.openUrl(url)
}

function ExternalMenuItem({
  label,
  url,
  icon
}: {
  label: string
  url: string
  icon: React.ReactNode
}): React.JSX.Element {
  return (
    <DropdownMenuItem onSelect={() => openExternalUrl(url)}>
      {icon}
      {label}
      <ExternalLink className="ml-auto size-3 text-muted-foreground" />
    </DropdownMenuItem>
  )
}

/** The rail's foot: one gear whose menu holds the account, Settings and the help items, as upstream's (ORCA-1652). */
export function SidebarSettingsHelpMenu(): React.JSX.Element {
  const openModal = useAppStore((s) => s.openModal)
  const openSettingsPage = useAppStore((s) => s.openSettingsPage)
  const openSettingsTarget = useAppStore((s) => s.openSettingsTarget)
  const updateStatus = useAppStore((s) => s.updateStatus)
  const activeView = useAppStore((s) => s.activeView)
  const setupProgress = useSetupGuideProgress(true, false, false)

  const settingsShortcut = useShortcutKeyDetails('app.settings')
  const [menuOpen, setMenuOpen] = useState(false)
  const [feedbackOpen, setFeedbackOpen] = useState(false)
  const [isRestartingOrca, setIsRestartingOrca] = useState(false)
  const lastShowOnboardingAtRef = React.useRef(0)
  const updateCheckModifiersRef = React.useRef(NO_UPDATE_CHECK_MODIFIERS)
  const mountedRef = useMountedRef()
  const updateCheckHint = getUpdateCheckHint()

  const showMilestones =
    setupProgress.ready && setupProgress.coreDoneCount < setupProgress.coreTotal

  const handleMenuOpenChange = (open: boolean): void => {
    setMenuOpen(open)
    updateCheckModifiersRef.current = NO_UPDATE_CHECK_MODIFIERS
  }

  const handleShowOnboarding = (): void => {
    const now = Date.now()
    if (now - lastShowOnboardingAtRef.current < 500) {
      return
    }
    lastShowOnboardingAtRef.current = now
    void showOnboardingFromRenderer()
  }

  const handleRestartOrca = (): void => {
    if (isRestartingOrca) {
      return
    }
    setIsRestartingOrca(true)
    toast.info(
      translate(
        'auto.components.sidebar.SidebarSettingsHelpMenu.5161eef55d',
        'Restarting Orca Lab…'
      )
    )
    void window.api.app.restart().catch((error) => {
      if (mountedRef.current) {
        setIsRestartingOrca(false)
        toast.error(
          translate(
            'auto.components.sidebar.SidebarSettingsHelpMenu.4e8f5710d3',
            "Couldn't restart Orca Lab."
          ),
          {
            description: error instanceof Error ? error.message : undefined
          }
        )
      }
    })
  }

  const openShortcutsSettings = (): void => {
    openSettingsTarget({ pane: 'shortcuts', repoId: null })
    openSettingsPage()
  }

  const handleCheckForUpdatesPointerDown = (event: React.PointerEvent): void => {
    updateCheckModifiersRef.current = {
      altKey: event.altKey,
      ctrlKey: event.ctrlKey,
      metaKey: event.metaKey,
      shiftKey: event.shiftKey
    }
  }

  const handleCheckForUpdates = (): void => {
    const modifiers = updateCheckModifiersRef.current
    updateCheckModifiersRef.current = NO_UPDATE_CHECK_MODIFIERS
    void window.api.updater.check(getUpdateCheckClickOptions(modifiers))
  }

  const openMilestones = (): void => {
    openModal('setup-guide', { telemetrySource: 'help_menu' })
  }

  const settingsLabel = translate(
    'auto.components.sidebar.SidebarSettingsHelpMenu.a428c25998',
    'Settings'
  )
  const openAccount = (): void => {
    openSettingsTarget({ pane: 'orca-account', repoId: null })
    openSettingsPage()
  }
  // Why one gear: upstream folds Help into Settings' menu at the rail foot, and the owner asked for it.
  return (
    <>
      <DropdownMenu modal={false} open={menuOpen} onOpenChange={handleMenuOpenChange}>
        <Tooltip>
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                data-team-rail="settings"
                aria-label={settingsLabel}
                aria-current={activeView === 'settings' ? 'page' : undefined}
                className={railButtonClassName(menuOpen || activeView === 'settings')}
              >
                <Settings2 className={RAIL_ICON_CLASS} strokeWidth={RAIL_ICON_STROKE} />
              </button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <TooltipContent side="right" sideOffset={6}>
            {settingsLabel}
          </TooltipContent>
        </Tooltip>
        <DropdownMenuContent side="right" align="end" sideOffset={8} className="w-56">
          <DropdownMenuItem data-gear-account="" onSelect={openAccount}>
            <CircleUserRound className="size-3.5" />
            {translate('teamSidebar.gear.account', 'Orca account')}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          {showMilestones ? (
            <DropdownMenuItem onSelect={openMilestones}>
              <img
                src={logo}
                alt=""
                aria-hidden="true"
                className="size-3.5 object-contain opacity-55"
              />
              {translate(
                'auto.components.sidebar.SidebarSettingsHelpMenu.f8a2c91d4e',
                'Milestones'
              )}
              <SetupGuideProgressRing
                done={setupProgress.coreDoneCount}
                total={setupProgress.coreTotal}
                sizeClassName="size-4"
                className="ml-auto"
              />
            </DropdownMenuItem>
          ) : null}
          <DropdownMenuItem onSelect={openSettingsPage}>
            <Settings2 className="size-3.5" />
            {settingsLabel}
            {settingsShortcut.keys.length > 0 ? (
              <DropdownMenuShortcut>
                <ShortcutKeyCombo
                  keys={settingsShortcut.keys}
                  doubleTap={settingsShortcut.doubleTap}
                  className="gap-0.5"
                  keyCapClassName="min-w-0 border-0 bg-transparent px-0 py-0 text-[11px] text-muted-foreground shadow-none"
                  separatorClassName="text-[11px] text-muted-foreground"
                />
              </DropdownMenuShortcut>
            ) : null}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onSelect={openShortcutsSettings}>
            <Keyboard className="size-3.5" />
            {translate(
              'auto.components.sidebar.SidebarSettingsHelpMenu.e565171a7c',
              'Keyboard Shortcuts'
            )}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setFeedbackOpen(true)}>
            <MessageSquareText className="size-3.5" />
            {translate(
              'auto.components.sidebar.SidebarSettingsHelpMenu.4cf5b868d7',
              'Send Feedback'
            )}
          </DropdownMenuItem>
          <DropdownMenuItem
            className="whitespace-nowrap"
            onClick={handleShowOnboarding}
            onSelect={handleShowOnboarding}
          >
            <School className="size-3.5" />
            {translate('auto.components.sidebar.SidebarSettingsHelpMenu.b7e4d2a19c', 'Onboarding')}
          </DropdownMenuItem>
          <ExternalMenuItem
            label={translate('auto.components.sidebar.SidebarSettingsHelpMenu.cdc87f897e', 'Docs')}
            url={ORCA_DOCS_INDEX_URL}
            icon={<BookOpen className="size-3.5" />}
          />
          <ExternalMenuItem
            label={translate(
              'auto.components.sidebar.SidebarSettingsHelpMenu.5f83d86d92',
              'Changelog'
            )}
            url={ORCA_CHANGELOG_URL}
            icon={<ScrollText className="size-3.5" />}
          />
          <ExternalMenuItem
            label={translate(
              'auto.components.sidebar.SidebarSettingsHelpMenu.5687ab246a',
              'GitHub'
            )}
            url={ORCA_REPOSITORY_URL}
            icon={<Github className="size-3.5" />}
          />
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={updateStatus.state === 'checking' || updateStatus.state === 'downloading'}
            onPointerDown={handleCheckForUpdatesPointerDown}
            onSelect={handleCheckForUpdates}
            title={updateCheckHint}
          >
            {updateStatus.state === 'checking' ? (
              <Loader2 className="size-3.5 animate-spin" />
            ) : (
              <RefreshCw className="size-3.5" />
            )}
            {translate(
              'auto.components.sidebar.SidebarSettingsHelpMenu.29c56f30ee',
              'Check for Updates'
            )}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={handleRestartOrca} disabled={isRestartingOrca}>
            <RotateCw className="size-3.5" />
            {translate(
              'auto.components.sidebar.SidebarSettingsHelpMenu.ad3d3ed7f1',
              'Restart Orca Lab'
            )}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <SidebarFeedbackDialog open={feedbackOpen} onOpenChange={setFeedbackOpen} />
    </>
  )
}
