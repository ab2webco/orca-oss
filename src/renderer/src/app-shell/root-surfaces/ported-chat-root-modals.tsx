import { Suspense } from 'react'
import { lazyWithRetry as lazy } from '@/lib/lazy-with-retry'
import { useAppStore } from '@/store'
import { ModalBoundary } from './app-root-surface-boundaries'
import { AgentCliUpdateFailedDialogHost } from '../../components/agent-cli-update/AgentCliUpdateFailedDialogHost'

const DiagramViewerModal = lazy(() => import('../../components/editor/diagrams/DiagramViewerModal'))
const NativeChatAccountUsageDialog = lazy(
  () => import('../../components/native-chat/usage/NativeChatAccountUsageDialog')
)

/** The root-hosted modals upstream v1.4.304's ported chat opens, mounted as its AppRootSurfaces does. */
export function PortedChatRootModals(): React.JSX.Element {
  const activeModal = useAppStore((s) => s.activeModal)
  return (
    <Suspense fallback={null}>
      {activeModal === 'chat-account-usage' ? (
        <ModalBoundary boundaryId="modal.chat-account-usage" resetKey>
          <NativeChatAccountUsageDialog />
        </ModalBoundary>
      ) : null}
      <AgentCliUpdateFailedDialogHost />
      {/* The viewer must outlive the virtualized chat row that opened it. */}
      {activeModal === 'diagram-viewer' ? (
        <ModalBoundary boundaryId="modal.diagram-viewer" resetKey>
          <DiagramViewerModal />
        </ModalBoundary>
      ) : null}
    </Suspense>
  )
}
