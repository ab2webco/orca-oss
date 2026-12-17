import React from 'react'
import { resolveTerminalTabTitle } from '../../../../shared/tab-title-resolution'
import type { OpenFile } from '../../store/slices/editor'
import { canToggleNativeChat } from '../terminal-chat/native-chat-availability'
import { resolveCommittedTitleAgentType } from '@/lib/pane-agent-evidence'
import SortableTab from './SortableTab'
import EditorFileTab from './EditorFileTab'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { agentTypeToIconAgent } from '@/lib/agent-status'
import BrowserTab from './BrowserTab'
import { NativeChatCliForkMenuItems } from './session-actions/NativeChatCliForkMenuItems'
import type { DropIndicator } from './drop-indicator'
import type { TabDragItemData } from '../tab-group/useTabDragSplit'
import { getTabDragLabel, type TabBarItem } from './tab-bar-item-model'
import type { TabBarProps } from './tab-bar-props'
import type { TabBarRuntimeModel } from './use-tab-bar-runtime-model'

export function renderTabBarItems({
  items,
  props,
  runtime,
  dropIndicatorByVisibleId,
  includeTopTabBorder,
  togglePinned
}: {
  items: TabBarItem[]
  props: TabBarProps
  runtime: TabBarRuntimeModel
  dropIndicatorByVisibleId: Map<string, DropIndicator>
  includeTopTabBorder: boolean
  togglePinned: (item: TabBarItem) => void
}): React.ReactNode[] {
  const {
    worktreeId,
    activeTabId,
    activeFileId,
    activeBrowserTabId,
    activeSimulatorTabId,
    activeTabType,
    expandedPaneByTabId,
    onActivate,
    onClose,
    onCloseOthers,
    onCloseToRight,
    onCloseToLeft,
    onSetCustomTitle,
    onSetTabColor,
    onTogglePaneExpand,
    onActivateFile,
    onCloseFile,
    onActivateBrowserTab,
    onCloseBrowserTab,
    onDuplicateBrowserTab,
    onCloseAllFiles,
    onMakePreviewFilePermanent
  } = props
  const {
    resolvedGroupId,
    generatedTabTitlesEnabled,
    unifiedTabByVisibleId,
    nativeChatEnabled,
    tabAgentTypesByTabId,
    nativeChatTabWideFallbackUnsafeTabsById,
    nativeChatTranscriptIsLocalReadable,
    toggleTabViewMode,
    statusByRelativePath
  } = runtime

  return items.map((item, index) => {
    const dragData: TabDragItemData = {
      kind: 'tab',
      worktreeId,
      groupId: resolvedGroupId,
      unifiedTabId: item.unifiedTabId,
      visibleTabId: item.id,
      tabType: item.type,
      label: getTabDragLabel(item, generatedTabTitlesEnabled),
      iconPath: item.type === 'editor' ? item.data.filePath : undefined,
      color: item.type === 'terminal' ? (item.data.color ?? null) : null
    }
    if (item.type === 'terminal') {
      const terminalTab = {
        ...item.data,
        title: resolveTerminalTabTitle(item.data, generatedTabTitlesEnabled, item.data.title)
      }
      const unifiedTabForItem = unifiedTabByVisibleId.get(item.id)
      // Carry the agent *identity* (not just "an agent exists") so the native-chat gate can reject agents like Grok.
      const resolvedAgent =
        resolveCommittedTitleAgentType(unifiedTabForItem?.label ?? '') ??
        resolveCommittedTitleAgentType(terminalTab.title)
      // Key the live-agent lookup by the backing terminal tab id: agent-status pane keys use it, not the unified tab id.
      const detectedAgent = tabAgentTypesByTabId[terminalTab.id] ?? null
      const tabWideFallbackSafe = nativeChatTabWideFallbackUnsafeTabsById[terminalTab.id] !== true
      const canToggleViewMode =
        unifiedTabForItem !== undefined &&
        canToggleNativeChat({
          experimentalNativeChatEnabled: nativeChatEnabled,
          contentType: 'terminal',
          launchAgent: tabWideFallbackSafe ? terminalTab.launchAgent : null,
          detectedAgent,
          resolvedAgent: tabWideFallbackSafe ? resolvedAgent : null,
          nativeChatTranscriptIsLocalReadable,
          isChatViewMode: unifiedTabForItem.viewMode === 'chat'
        })
      return (
        <SortableTab
          key={item.id}
          tab={terminalTab}
          unifiedTabId={item.unifiedTabId}
          groupId={resolvedGroupId}
          tabCount={items.length}
          canToggleViewMode={canToggleViewMode}
          isChatView={nativeChatEnabled && unifiedTabForItem?.viewMode === 'chat'}
          onToggleViewMode={
            unifiedTabForItem ? () => toggleTabViewMode(unifiedTabForItem.id) : undefined
          }
          hasTabsToRight={index < items.length - 1}
          hasTabsToLeft={index > 0}
          isActive={
            (activeTabType === 'terminal' || activeTabType === 'simulator') &&
            item.id === activeTabId
          }
          isPinned={item.isPinned}
          isExpanded={expandedPaneByTabId[item.id] === true}
          onActivate={onActivate}
          onClose={onClose}
          onCloseOthers={onCloseOthers}
          onCloseToRight={onCloseToRight}
          onCloseToLeft={onCloseToLeft}
          onSetCustomTitle={onSetCustomTitle}
          onSetTabColor={onSetTabColor}
          onTogglePin={() => togglePinned(item)}
          onToggleExpand={onTogglePaneExpand}
          dragData={dragData}
          dropIndicator={dropIndicatorByVisibleId.get(item.id) ?? null}
          includeTopTabBorder={includeTopTabBorder}
        />
      )
    }
    if (item.type === 'browser') {
      return (
        <BrowserTab
          key={item.id}
          tab={item.data}
          isActive={activeTabType === 'browser' && activeBrowserTabId === item.id}
          isPinned={item.isPinned}
          hasTabsToRight={index < items.length - 1}
          hasTabsToLeft={index > 0}
          tabCount={items.length}
          onActivate={() => onActivateBrowserTab?.(item.id)}
          onClose={() => onCloseBrowserTab?.(item.id)}
          onCloseOthers={() => onCloseOthers(item.id)}
          onCloseToRight={() => onCloseToRight(item.id)}
          onCloseToLeft={() => onCloseToLeft(item.id)}
          onDuplicate={
            runtime.managedBrowserCreationEnabled
              ? () => onDuplicateBrowserTab?.(item.id)
              : undefined
          }
          onTogglePin={() => togglePinned(item)}
          dragData={dragData}
          dropIndicator={dropIndicatorByVisibleId.get(item.id) ?? null}
          includeTopTabBorder={includeTopTabBorder}
        />
      )
    }
    if (item.type === 'simulator' || item.type === 'agent-session') {
      const simulatorLabel =
        item.data.label || (item.type === 'agent-session' ? 'Chat' : 'Mobile Emulator')
      const simulatorFile: OpenFile & { tabId: string } = {
        id: item.id,
        tabId: item.id,
        filePath: simulatorLabel,
        relativePath: simulatorLabel,
        worktreeId,
        language: item.type,
        isPreview: false,
        isDirty: false,
        mode: 'edit'
      }
      return (
        <EditorFileTab
          key={item.id}
          file={simulatorFile}
          isActive={
            item.type === 'agent-session'
              ? activeTabType === 'agent-session' && item.id === activeTabId
              : activeTabType === 'simulator' && item.id === activeSimulatorTabId
          }
          isPinned={item.isPinned}
          hasTabsToRight={index < items.length - 1}
          hasTabsToLeft={index > 0}
          tabCount={items.length}
          statusByRelativePath={statusByRelativePath}
          onActivate={() => onActivateFile?.(item.id)}
          onClose={() => onCloseFile?.(item.id)}
          onCloseOthers={() => onCloseOthers(item.id)}
          onCloseToRight={() => onCloseToRight(item.id)}
          onCloseToLeft={() => onCloseToLeft(item.id)}
          onCloseAll={() => onCloseAllFiles?.()}
          onMakePermanent={() => {}}
          onTogglePin={() => togglePinned(item)}
          dragData={dragData}
          dropIndicator={dropIndicatorByVisibleId.get(item.id) ?? null}
          includeTopTabBorder={includeTopTabBorder}
          // Why: upstream's tab row draws a chat tab with its agent's icon, not a file's.
          leadingIcon={
            item.type === 'agent-session' ? (
              <span className="mr-1 inline-flex shrink-0">
                <AgentIcon agent={agentTypeToIconAgent(item.data.agentSessionAgent)} size={12} />
              </span>
            ) : undefined
          }
          // Why: a structured chat has no terminal beneath it, so its way back is upstream's CLI fork.
          sessionMenuItems={
            item.type === 'agent-session' ? (
              <NativeChatCliForkMenuItems
                tab={{ id: item.unifiedTabId, worktreeId }}
                nativeChat={{
                  sessionId: item.data.entityId,
                  agent: item.data.agentSessionAgent
                }}
                leadingSeparator
                menuKind="dropdown"
              />
            ) : undefined
          }
        />
      )
    }
    return (
      <EditorFileTab
        key={item.id}
        file={item.data}
        isActive={
          (activeTabType === 'editor' || activeTabType === 'simulator') && activeFileId === item.id
        }
        isPinned={item.isPinned}
        hasTabsToRight={index < items.length - 1}
        hasTabsToLeft={index > 0}
        tabCount={items.length}
        statusByRelativePath={statusByRelativePath}
        onActivate={() => onActivateFile?.(item.id)}
        onClose={() => onCloseFile?.(item.id)}
        onCloseOthers={() => onCloseOthers(item.id)}
        onCloseToRight={() => onCloseToRight(item.id)}
        onCloseToLeft={() => onCloseToLeft(item.id)}
        onCloseAll={() => onCloseAllFiles?.()}
        onMakePermanent={() => onMakePreviewFilePermanent?.(item.data.id, item.data.tabId)}
        onTogglePin={() => togglePinned(item)}
        dragData={dragData}
        dropIndicator={dropIndicatorByVisibleId.get(item.id) ?? null}
        includeTopTabBorder={includeTopTabBorder}
      />
    )
  })
}
