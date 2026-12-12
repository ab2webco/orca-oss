import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { findWorktreeById } from '@/store/slices/worktree-helpers'
import { getRepoExecutionHostId } from '../../../../shared/execution-host'
import { hostDisplayLabel } from '@/lib/local-host-display-label'
import { nativeChatComposerFooterParts } from './native-chat-composer-footer'
import { useNativeChatPaneStatusLine } from './native-chat-pane-status-line-store'

type HostAndFolder = { hostLabel: string | null; folderPath: string | null }

function useTabHostAndFolder(terminalTabId: string): HostAndFolder {
  return useAppStore(
    useShallow((s): HostAndFolder => {
      for (const [worktreeId, tabs] of Object.entries(s.tabsByWorktree)) {
        if (!tabs.some((tab) => tab.id === terminalTabId)) {
          continue
        }
        const worktree = findWorktreeById(s.worktreesByRepo, worktreeId)
        const repo = worktree ? s.repos.find((entry) => entry.id === worktree.repoId) : undefined
        return {
          hostLabel: repo ? hostDisplayLabel(getRepoExecutionHostId(repo)) : null,
          folderPath: worktree?.path ?? null
        }
      }
      return { hostLabel: null, folderPath: null }
    })
  )
}

/** Muted line under the chat input: machine · folder · ctx · account · 5h/7d, live (ORCA-1687). */
export function NativeChatComposerFooter({
  terminalTabId,
  paneKey
}: {
  terminalTabId: string
  paneKey: string
}): React.JSX.Element | null {
  const { hostLabel, folderPath } = useTabHostAndFolder(terminalTabId)
  const live = useNativeChatPaneStatusLine(paneKey)
  const accountLabel = useAppStore((s) =>
    live?.accountId
      ? (s.claudeAccountRoster.accounts.find((account) => account.id === live.accountId)?.email ??
        null)
      : null
  )
  const parts = nativeChatComposerFooterParts({ hostLabel, folderPath, live, accountLabel })
  if (parts.length === 0) {
    return null
  }
  return (
    <div
      data-native-chat-composer-footer=""
      className="mt-1.5 truncate px-1 text-[11px] text-muted-foreground tabular-nums"
      title={parts.join(' · ')}
    >
      {parts.join(' · ')}
    </div>
  )
}
