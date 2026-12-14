import React from 'react'
import { EyeOff, Github, Gitlab, ListTodo } from 'lucide-react'
import { JiraIcon } from '@/components/icons/JiraIcon'
import { LinearIcon } from '@/components/icons/LinearIcon'
import { PlaneIcon } from '@/components/icons/PlaneIcon'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger
} from '@/components/ui/context-menu'
import { PER_REPO_FETCH_LIMIT } from '@/lib/new-workspace'
import { getLocalPreflightContext, localPreflightContextKey } from '@/lib/local-preflight-context'
import { useAppStore } from '@/store'
import { useRepoMap } from '@/store/selectors'
import { translate } from '@/i18n/i18n'
import { isGitRepoKind } from '../../../../shared/repo-kind'
import { getTaskPresetQuery } from '../../../../shared/task-preset-query'
import {
  normalizeVisibleTaskProviders,
  restoreAvailableDefaultTaskProvider,
  resolveVisibleTaskProvider,
  type TaskProvider
} from '../../../../shared/task-providers'
import { RailButton } from './team-sidebar-rail-button'

function providerItems(): {
  provider: TaskProvider
  label: string
  icon: React.ReactNode
}[] {
  return [
    {
      provider: 'github',
      label: translate('auto.components.sidebar.SidebarNav.0ccba862b8', 'Open GitHub tasks'),
      icon: <Github className="size-3.5" aria-hidden />
    },
    {
      provider: 'gitlab',
      label: translate('auto.components.sidebar.SidebarNav.196c1b5362', 'Open GitLab tasks'),
      icon: <Gitlab className="size-3.5" aria-hidden />
    },
    {
      provider: 'linear',
      label: translate('auto.components.sidebar.SidebarNav.c39ab10000', 'Open Linear tasks'),
      icon: <LinearIcon className="size-3.5" />
    },
    {
      provider: 'jira',
      label: translate('auto.components.sidebar.SidebarNav.e7ad3c540d', 'Open Jira tasks'),
      icon: <JiraIcon className="size-3.5" />
    },
    {
      provider: 'plane',
      label: translate('auto.components.sidebar.SidebarNav.planeOpenTasks', 'Open Plane tasks'),
      icon: <PlaneIcon className="size-3.5" />
    }
  ]
}

/** The rail's Tasks entry: it warms the default provider's list on hover, and its right-click menu opens one provider or hides the entry. */
export function TeamSidebarRailTasks(): React.JSX.Element | null {
  const openTaskPage = useAppStore((s) => s.openTaskPage)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const activeView = useAppStore((s) => s.activeView)
  const repos = useAppStore((s) => s.repos)
  const repoMap = useRepoMap()
  const canBrowseTasks = repos.some((repo) => isGitRepoKind(repo))
  const showTasksButton = useAppStore((s) => s.settings?.showTasksButton !== false)
  const rawVisibleTaskProviders = useAppStore((s) => s.settings?.visibleTaskProviders)
  const defaultTaskSource = useAppStore((s) => s.settings?.defaultTaskSource ?? 'github')
  const preflightStatus = useAppStore((s) => s.preflightStatus)
  const preflightStatusChecked = useAppStore((s) => s.preflightStatusChecked)
  const preflightStatusContextKey = useAppStore((s) => s.preflightStatusContextKey)
  const refreshPreflightStatus = useAppStore((s) => s.refreshPreflightStatus)
  const expectedPreflightContextKey = useAppStore((s) =>
    localPreflightContextKey(getLocalPreflightContext(s))
  )
  const linearStatus = useAppStore((s) => s.linearStatus)
  const linearStatusChecked = useAppStore((s) => s.linearStatusChecked)
  const checkLinearConnection = useAppStore((s) => s.checkLinearConnection)
  const prefetchWorkItems = useAppStore((s) => s.prefetchWorkItems)
  const activeRepoId = useAppStore((s) => s.activeRepoId)
  const defaultTaskViewPreset = useAppStore((s) => s.settings?.defaultTaskViewPreset ?? 'all')
  const preferredVisibleTaskProviders = React.useMemo(
    () => normalizeVisibleTaskProviders(rawVisibleTaskProviders),
    [rawVisibleTaskProviders]
  )
  const preflightStatusCurrent = preflightStatusContextKey === expectedPreflightContextKey
  const visibleTaskProviders = React.useMemo(
    () =>
      restoreAvailableDefaultTaskProvider(
        preferredVisibleTaskProviders,
        {
          gitlabInstalled: preflightStatusCurrent && preflightStatus?.glab?.installed === true,
          linearConnected: linearStatus.connected === true
        },
        defaultTaskSource
      ),
    [
      defaultTaskSource,
      linearStatus.connected,
      preferredVisibleTaskProviders,
      preflightStatusCurrent,
      preflightStatus?.glab?.installed
    ]
  )
  const resolvedDefaultTaskSource = React.useMemo(
    () => resolveVisibleTaskProvider(defaultTaskSource, visibleTaskProviders),
    [defaultTaskSource, visibleTaskProviders]
  )

  React.useEffect(() => {
    if (!preflightStatusChecked || !preflightStatusCurrent) {
      void refreshPreflightStatus()
    }
    if (!linearStatusChecked) {
      void checkLinearConnection()
    }
  }, [
    checkLinearConnection,
    linearStatusChecked,
    preflightStatusChecked,
    preflightStatusCurrent,
    refreshPreflightStatus
  ])

  const handlePrefetch = React.useCallback(() => {
    if (!canBrowseTasks || resolvedDefaultTaskSource !== 'github') {
      return
    }
    const activeRepo = activeRepoId ? (repoMap.get(activeRepoId) ?? null) : null
    const activeGitRepo = activeRepo && isGitRepoKind(activeRepo) ? activeRepo : null
    const firstGitRepo = activeGitRepo ?? repos.find((r) => isGitRepoKind(r))
    if (firstGitRepo?.path) {
      prefetchWorkItems(
        firstGitRepo.id,
        firstGitRepo.path,
        PER_REPO_FETCH_LIMIT,
        getTaskPresetQuery(defaultTaskViewPreset)
      )
    }
  }, [
    activeRepoId,
    canBrowseTasks,
    defaultTaskViewPreset,
    prefetchWorkItems,
    repoMap,
    repos,
    resolvedDefaultTaskSource
  ])

  if (!showTasksButton) {
    return null
  }
  const shortcuts = providerItems().filter((item) => visibleTaskProviders.includes(item.provider))

  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <RailButton
          id="tasks"
          icon={ListTodo}
          label={translate('auto.components.sidebar.SidebarNav.fee535205b', 'Tasks')}
          active={activeView === 'tasks'}
          aria-disabled={!canBrowseTasks}
          className={canBrowseTasks ? undefined : 'cursor-not-allowed opacity-50'}
          onClick={() => {
            if (canBrowseTasks) {
              openTaskPage()
            }
          }}
          onPointerEnter={handlePrefetch}
          onFocus={handlePrefetch}
        />
      </ContextMenuTrigger>
      <ContextMenuContent>
        {canBrowseTasks
          ? shortcuts.map((item) => (
              <ContextMenuItem
                key={item.provider}
                onSelect={() => openTaskPage({ taskSource: item.provider })}
              >
                {item.icon}
                {item.label}
              </ContextMenuItem>
            ))
          : null}
        {canBrowseTasks && shortcuts.length > 0 ? <ContextMenuSeparator /> : null}
        <ContextMenuItem onSelect={() => void updateSettings({ showTasksButton: false })}>
          <EyeOff className="size-3.5" />
          {translate('auto.components.sidebar.SidebarNav.d599269755', 'Hide from sidebar')}
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
  )
}
