import { Suspense } from 'react'
import { lazyWithRetry as lazy } from '@/lib/lazy-with-retry'
import { useAppStore } from '@/store'
import { isStructuredTab } from '../../../../shared/agent-session/view/structured-agent-session-tab'

const LazyStructuredAgentSessionPaneOverlayLayer = lazy(
  () => import('./pane/routing/StructuredAgentSessionPaneOverlayLayer')
)

/** Mounts upstream's structured chat layer only while the worktree has a structured chat tab. */
export function StructuredChatLayerMount({
  worktreeId,
  isWorktreeActive
}: {
  worktreeId: string
  isWorktreeActive: boolean
}): React.JSX.Element | null {
  const hasStructuredTabs = useAppStore(
    (state) => state.unifiedTabsByWorktree[worktreeId]?.some(isStructuredTab) ?? false
  )
  if (!hasStructuredTabs) {
    return null
  }
  return (
    <Suspense fallback={null}>
      <LazyStructuredAgentSessionPaneOverlayLayer
        worktreeId={worktreeId}
        isWorktreeActive={isWorktreeActive}
        useWindowChatSurface={false}
      />
    </Suspense>
  )
}
