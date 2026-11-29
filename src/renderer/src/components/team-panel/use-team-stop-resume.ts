import { useMemo } from 'react'
import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { callRuntimeRpc, type RuntimeClientTarget } from '@/runtime/runtime-rpc-client'
import { gameInboxTargetOf } from '@/components/game-inbox/game-owner-questions-client'
import type { TeamPanelGameModel } from '../../../../shared/team-panel-model-types'
import { refreshTeamPanelModel } from './use-team-panel-model'

const STOP_SWITCH_TIMEOUT_MS = 15_000

/** Clears the project's STOP on the lead's host, as `orca game resume` does; null when there is none to clear. */
export function teamStopResumeOf(args: {
  stopped: boolean
  target: RuntimeClientTarget
  leadWorktreeId: string | null
  call?: typeof callRuntimeRpc
  refresh?: () => void
  failed?: (error: unknown) => void
}): (() => Promise<void>) | null {
  const { leadWorktreeId } = args
  if (!args.stopped || !leadWorktreeId) {
    return null
  }
  const call = args.call ?? callRuntimeRpc
  return async () => {
    try {
      await call(
        args.target,
        'game.stopSwitch',
        { worktreeId: leadWorktreeId, set: false },
        { timeoutMs: STOP_SWITCH_TIMEOUT_MS }
      )
    } catch (error) {
      args.failed?.(error)
    } finally {
      args.refresh?.()
    }
  }
}

const failed = (): void => {
  toast.error(translate('teamPanel.stopped.resumeFailed', 'Could not clear the STOP'))
}

export function useTeamStopResume(model: TeamPanelGameModel): (() => Promise<void>) | null {
  const hostId = useAppStore((s) => s.activeWorkspaceExecutionHostId)
  const stopped = model.stopped !== null
  const leadWorktreeId = model.lead.worktreeId
  return useMemo(
    () =>
      teamStopResumeOf({
        stopped,
        target: gameInboxTargetOf(hostId),
        leadWorktreeId,
        refresh: refreshTeamPanelModel,
        failed
      }),
    [hostId, leadWorktreeId, stopped]
  )
}
