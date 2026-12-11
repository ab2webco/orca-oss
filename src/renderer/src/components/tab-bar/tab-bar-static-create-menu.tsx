import React from 'react'
import { FilePlus, FileText, Globe, Settings, Smartphone, TerminalSquare } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { MobileEmulatorTabIntroCallout } from '../emulator-pane/MobileEmulatorTabIntroCallout'
import { ShellIcon } from './shell-icons'
import { renderNewTabCreateIconRow, type NewTabCreateIconRowItem } from './NewTabCreateIconRow'
import type { WindowsShellMenuEntry } from './tab-bar-windows-shell-options'
import {
  isMacOs,
  type resolveWindowsPowerShellImplementationSetting
} from './use-tab-bar-runtime-model'
import type { TabBarProps } from './tab-bar-props'
import { resolveWindowsShellLaunchTarget } from './windows-shell-launch'

const ICON = 'size-4'

export function renderTabBarStaticCreateMenu({
  terminalOnly,
  mobileEmulatorEnabled,
  managedBrowserCreationEnabled,
  mobileEmulatorCreationEnabled,
  workspaceHasSimulatorTab,
  showMobileEmulatorIntroCallout,
  props,
  windowsShellEntries,
  defaultWindowsPowerShellImplementation,
  pwshAvailable,
  queueNewActiveTerminalFocusAfterNewTabMenuClose,
  closeMenu
}: {
  props: TabBarProps
  terminalOnly: boolean
  mobileEmulatorEnabled: boolean
  managedBrowserCreationEnabled: boolean
  mobileEmulatorCreationEnabled: boolean
  workspaceHasSimulatorTab: boolean
  showMobileEmulatorIntroCallout: boolean
  windowsShellEntries: WindowsShellMenuEntry[] | undefined
  defaultWindowsPowerShellImplementation: ReturnType<
    typeof resolveWindowsPowerShellImplementationSetting
  >
  pwshAvailable: boolean
  queueNewActiveTerminalFocusAfterNewTabMenuClose: () => void
  closeMenu: () => void
}): React.ReactNode {
  const {
    newTabMenuOrder = 'default',
    onNewTerminalTab,
    onNewTerminalWithShell,
    onNewBrowserTab,
    onNewSimulatorTab,
    onNewFileTab,
    onOpenFileTab
  } = props
  const terminalItems: NewTabCreateIconRowItem[] =
    windowsShellEntries && onNewTerminalWithShell
      ? windowsShellEntries.map((entry, index) => ({
          id: `terminal:${entry.shell}`,
          label: `${translate('auto.components.tab.bar.TabBar.7c1313d237', 'New Terminal:')} ${entry.label}`,
          icon: <ShellIcon shell={entry.shell} size={16} />,
          // Why the first only: it is the default shell, the one New Terminal's shortcut opens.
          actionId: index === 0 ? ('tab.newTerminal' as const) : undefined,
          onSelect: () => {
            // Why: menu models shell categories not executables; preserve the user's chosen PowerShell 7+ over inbox powershell.exe.
            queueNewActiveTerminalFocusAfterNewTabMenuClose()
            onNewTerminalWithShell(
              resolveWindowsShellLaunchTarget(
                entry.shell,
                defaultWindowsPowerShellImplementation,
                pwshAvailable
              )
            )
          }
        }))
      : [
          {
            id: 'terminal',
            label: translate('auto.components.tab.bar.TabBar.d364f3c8d4', 'New Terminal'),
            icon: <TerminalSquare className={ICON} />,
            actionId: 'tab.newTerminal',
            onSelect: () => {
              queueNewActiveTerminalFocusAfterNewTabMenuClose()
              onNewTerminalTab()
            }
          }
        ]
  const browserItems: NewTabCreateIconRowItem[] =
    !terminalOnly && managedBrowserCreationEnabled
      ? [
          {
            id: 'browser',
            label: translate('auto.components.tab.bar.TabBar.4833fb2cbe', 'New Browser Tab'),
            icon: <Globe className={ICON} />,
            actionId: 'tab.newBrowser',
            onSelect: onNewBrowserTab
          }
        ]
      : []
  const markdownItems: NewTabCreateIconRowItem[] = [
    ...(!terminalOnly && onNewFileTab
      ? [
          {
            id: 'markdown',
            label: translate('auto.components.tab.bar.TabBar.3d5d6c960d', 'New Markdown'),
            icon: <FilePlus className={ICON} />,
            actionId: 'tab.newMarkdown' as const,
            onSelect: onNewFileTab
          }
        ]
      : []),
    ...(!terminalOnly && onOpenFileTab
      ? [
          {
            id: 'open-markdown',
            label: translate('auto.components.tab.bar.TabBar.4f327c8b3d', 'Open Markdown...'),
            icon: <FileText className={ICON} />,
            actionId: 'tab.openMarkdown' as const,
            onSelect: onOpenFileTab
          }
        ]
      : [])
  ]
  const simulatorItems: NewTabCreateIconRowItem[] =
    !terminalOnly && mobileEmulatorEnabled && mobileEmulatorCreationEnabled && onNewSimulatorTab
      ? [
          {
            id: 'mobile-emulator',
            label: workspaceHasSimulatorTab
              ? translate('auto.components.tab.bar.TabBar.b426bb2615', 'Go to Mobile Emulator')
              : translate('auto.components.tab.bar.TabBar.fd2b42aaa3', 'New Mobile Emulator'),
            ...(workspaceHasSimulatorTab
              ? {
                  hint: translate(
                    'auto.components.tab.bar.TabBar.aea43b5748',
                    'Open the existing emulator tab.'
                  )
                }
              : {}),
            icon: <Smartphone className={ICON} />,
            actionId: 'tab.newSimulator',
            onSelect: onNewSimulatorTab
          }
        ]
      : []
  // Why a gear: upstream's row ends in one; ours opens the shortcuts its tooltips name.
  const shortcutsItem: NewTabCreateIconRowItem = {
    id: 'shortcuts',
    label: translate('newTabMenu.createRow.shortcuts', 'Edit shortcuts…'),
    icon: <Settings className={ICON} />,
    onSelect: () => {
      const store = useAppStore.getState()
      store.openSettingsTarget({ pane: 'shortcuts', repoId: null })
      store.openSettingsPage()
    }
  }
  const mobileEmulatorIntroMenuBlock =
    showMobileEmulatorIntroCallout &&
    !terminalOnly &&
    isMacOs &&
    mobileEmulatorEnabled &&
    mobileEmulatorCreationEnabled &&
    onNewSimulatorTab ? (
      <MobileEmulatorTabIntroCallout />
    ) : null

  const items =
    newTabMenuOrder === 'markdown-first'
      ? [...markdownItems, ...terminalItems, ...browserItems, ...simulatorItems]
      : [...terminalItems, ...browserItems, ...markdownItems, ...simulatorItems]

  return (
    <>
      {renderNewTabCreateIconRow([...items, shortcutsItem], closeMenu)}
      {mobileEmulatorIntroMenuBlock}
    </>
  )
}
