// ORCA-1718 stand-in: delegates to our sidebar's workspace status hook.
import { useWorktreeActivityStatus as useOurWorktreeActivityStatus } from '@/components/sidebar/use-worktree-activity-status'
import type { WorktreeStatus } from '../../../../../../shared/worktree/row-display/worktree-status-rollup'

export function useWorktreeActivityStatus(worktreeId: string): WorktreeStatus {
  return useOurWorktreeActivityStatus(worktreeId)
}
