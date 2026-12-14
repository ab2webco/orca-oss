// ORCA-1718 stand-in: tab moves between chat and terminal are not offered on our build, so no
// tab asks for a History list; this answers with the local workspace's own sessions only.
import type { AppState } from '@/store/types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../../shared/execution-host/execution-host'
import type { AiVaultSessionListRequest } from './ai-vault-session-list-request'

export function resolveAiVaultPanelSessionListRequest(
  _state: AppState,
  _workspaceId: string
): AiVaultSessionListRequest {
  return {
    scopePaths: [],
    scopeOnly: true,
    executionHostScope: LOCAL_EXECUTION_HOST_ID,
    sessionLimit: 250
  }
}
