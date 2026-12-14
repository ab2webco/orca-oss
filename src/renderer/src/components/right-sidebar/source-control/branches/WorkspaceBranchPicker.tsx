// ORCA-1718 stand-in: never rendered on our build, since no copy resolves a git owner target.
import type { ReactNode } from 'react'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

export type WorkspaceBranchPickerProps = {
  worktreeId: string
  worktreePath: string
  hostId: ExecutionHostId
  repoId: string
  target: RuntimeClientTarget
  branch: string
  agentNotice?: string
  trigger?: ReactNode
  refreshOnOpen?: boolean
  onCopyBranch?: () => void
  onLanded: () => void
}

export function WorkspaceBranchPicker(_props: WorkspaceBranchPickerProps): null {
  return null
}
