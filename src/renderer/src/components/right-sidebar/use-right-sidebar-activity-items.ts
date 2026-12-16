import { useMemo } from 'react'
import {
  Cable,
  GitPullRequest,
  House,
  Inbox,
  Plug,
  Files,
  GitBranch,
  ListChecks,
  Workflow
} from 'lucide-react'
import { useAppStore } from '@/store'
import { useRepoById } from '@/store/selectors'
import { isFolderRepo } from '../../../../shared/repo-kind'
import { parseWorkspaceKey } from '../../../../shared/workspace-scope'
import { getVisibleRightSidebarActivityItems } from './right-sidebar-activity-visibility'
import { getPluginPanelActivityItems } from './plugin-panel-activity-items'
import {
  collectInstalledPluginTabKeys,
  usePluginPanels,
  usePluginPanelsStore,
  type PluginPanelsFetchStatus
} from '@/store/plugin-panels'
import { useShortcutLabel } from '@/hooks/useShortcutLabel'
import { translate } from '@/i18n/i18n'
import { AgentSessionHistoryIcon } from './agent-session-history-icon'
import type { ActivityBarItem } from './activity-bar-buttons'
import { useTeamSidebarAgent } from '../team-sidebar/use-team-sidebar-agent'
import { useTeamSidebarStore } from '../team-sidebar/team-sidebar-store'
import {
  AGENT_CONNECTORS_TAB_SHOWN,
  agentRightSidebarItemOrder
} from '../team-sidebar/team-sidebar-agent-view'

export type RightSidebarActivityItems = {
  visibleItems: ActivityBarItem[]
  activeFolderWorkspaceKey: string | null
  pluginSystemEnabled: boolean
  pluginFetchStatus: PluginPanelsFetchStatus
  installedPluginTabKeys: Set<string>
}

/** The selected agent's strip: Home first, Sessions and Explorer named Chats and Files. */
function agentActivityItems(items: readonly ActivityBarItem[]): ActivityBarItem[] {
  const own: ActivityBarItem[] = [
    { id: 'agent', icon: House, title: translate('teamSidebar.agent.home', 'Home'), shortcut: '' },
    {
      id: 'agent-inbox',
      icon: Inbox,
      title: translate('teamPanel.tabs.inbox.title', 'Inbox'),
      shortcut: ''
    },
    {
      id: 'agent-prs',
      icon: GitPullRequest,
      title: translate('teamPanel.tabs.prs.title', 'PRs'),
      shortcut: ''
    },
    ...(AGENT_CONNECTORS_TAB_SHOWN
      ? [
          {
            id: 'agent-connectors' as const,
            icon: Cable,
            title: translate('teamSidebar.agent.connectors', 'Connectors'),
            shortcut: ''
          }
        ]
      : [])
  ]
  const renamed = items.map((item) =>
    item.id === 'vault'
      ? { ...item, title: translate('teamSidebar.agent.chats', 'Chats') }
      : item.id === 'explorer'
        ? { ...item, title: translate('teamSidebar.agent.files', 'Files') }
        : item
  )
  const byId = new Map<string, ActivityBarItem>([...own, ...renamed].map((item) => [item.id, item]))
  return agentRightSidebarItemOrder([...byId.keys()]).flatMap((id) => {
    const item = byId.get(id)
    return item ? [item] : []
  })
}

export function useRightSidebarActivityItems({
  rightSidebarOpen
}: {
  rightSidebarOpen: boolean
}): RightSidebarActivityItems {
  const explorerShortcut = useShortcutLabel('sidebar.explorer.toggle')
  const sourceControlShortcut = useShortcutLabel('sidebar.sourceControl.toggle')
  const checksShortcut = useShortcutLabel('sidebar.checks.toggle')
  const portsShortcut = useShortcutLabel('sidebar.ports.toggle')
  const activeWorktreeId = useAppStore((s) => (rightSidebarOpen ? s.activeWorktreeId : null))
  // Why: source control and checks are meaningless for non-git folders.
  // Hide those tabs so the activity bar only shows relevant actions.
  const activeWorktree = useAppStore((s) =>
    activeWorktreeId ? (s.getKnownWorktreeById(activeWorktreeId) ?? null) : null
  )
  const activeRepo = useRepoById(activeWorktree?.repoId ?? null)
  const activeWorkspaceScope = parseWorkspaceKey(activeWorktreeId ?? '')
  const isFolderWorkspace = activeWorkspaceScope?.type === 'folder'
  const isFolder = isFolderWorkspace || (activeRepo ? isFolderRepo(activeRepo) : false)
  const isSshRepo = Boolean(activeRepo?.connectionId)
  const pluginSystemEnabled = useAppStore((s) => s.settings?.pluginSystemEnabled === true)
  const pluginPanels = usePluginPanels()
  const visiblePluginPanels = useMemo(
    () => (pluginSystemEnabled ? pluginPanels : []),
    [pluginPanels, pluginSystemEnabled]
  )
  const installedPlugins = usePluginPanelsStore((s) => s.plugins)
  const pluginFetchStatus = usePluginPanelsStore((s) => s.fetchStatus)
  const pluginPanelErrors = usePluginPanelsStore((s) => s.panelErrors)
  const agentSelected = useTeamSidebarAgent() !== null
  const overview = useTeamSidebarStore((s) => s.overview)
  const installedPluginTabKeys = useMemo(
    () => collectInstalledPluginTabKeys(installedPlugins),
    [installedPlugins]
  )

  const activityItems = useMemo<ActivityBarItem[]>(
    () => [
      {
        id: 'explorer',
        icon: Files,
        title: translate('auto.components.right.sidebar.index.8bc2bbc3a0', 'Explorer'),
        shortcut: explorerShortcut === 'Unassigned' ? '' : explorerShortcut
      },
      {
        id: 'vault',
        icon: AgentSessionHistoryIcon,
        title: translate('rightSidebar.sessions', 'Sessions'),
        shortcut: ''
      },
      {
        id: 'workspaces',
        icon: Workflow,
        title: translate(
          'auto.components.right.sidebar.index.folderWorkspaces',
          'Attached worktrees'
        ),
        shortcut: '',
        folderOnly: true
      },
      {
        id: 'pr-checks',
        icon: ListChecks,
        title: translate('auto.components.right.sidebar.index.parentPrChecks', 'PR Checks'),
        shortcut: '',
        folderOnly: true
      },
      {
        id: 'source-control',
        icon: GitBranch,
        title: translate('auto.components.right.sidebar.index.0314901467', 'Source Control'),
        shortcut: sourceControlShortcut === 'Unassigned' ? '' : sourceControlShortcut,
        gitOnly: true
      },
      {
        id: 'checks',
        icon: ListChecks,
        title: translate('auto.components.right.sidebar.index.83a10e3c44', 'Checks'),
        shortcut: checksShortcut === 'Unassigned' ? '' : checksShortcut,
        gitOnly: true
      },
      {
        id: 'ports',
        icon: Plug,
        title: translate('auto.components.right.sidebar.index.441733b630', 'Ports'),
        shortcut: portsShortcut === 'Unassigned' ? '' : portsShortcut,
        sshOnly: true
      },
      // Why: plugin panels append after the built-in tabs so core navigation
      // keeps stable positions regardless of which plugins are installed.
      ...getPluginPanelActivityItems(visiblePluginPanels, pluginPanelErrors)
    ],
    [
      checksShortcut,
      explorerShortcut,
      pluginPanelErrors,
      visiblePluginPanels,
      portsShortcut,
      sourceControlShortcut
    ]
  )

  // Why: with a lead or member selected the strip becomes that agent's, as upstream's bot view does (ORCA-1652).
  // Why Home alone with All teams: no one agent is selected, so its Inbox and PRs have no owner (ORCA-1783).
  const stripItems = useMemo(
    () =>
      agentSelected
        ? agentActivityItems(activityItems)
        : overview
          ? [
              {
                id: 'agent' as const,
                icon: House,
                title: translate('teamsHome.title', 'All teams'),
                shortcut: ''
              },
              ...activityItems
            ]
          : activityItems,
    [activityItems, agentSelected, overview]
  )
  const visibleItems = useMemo(
    () =>
      getVisibleRightSidebarActivityItems(stripItems, {
        isFolder,
        isFolderWorkspace,
        isSshRepo
      }),
    [stripItems, isFolder, isFolderWorkspace, isSshRepo]
  )

  const activeFolderWorkspaceKey = isFolderWorkspace ? (activeWorktreeId ?? null) : null

  return {
    visibleItems,
    activeFolderWorkspaceKey,
    pluginSystemEnabled,
    pluginFetchStatus,
    installedPluginTabKeys
  }
}
