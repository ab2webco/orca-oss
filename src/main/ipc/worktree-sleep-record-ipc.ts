import { ipcMain } from 'electron'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'

export function registerWorktreeSleepRecordHandler(
  runtime: Pick<OrcaRuntimeService, 'retireStrandedSleepRecord'>
): void {
  ipcMain.removeHandler('worktrees:retireStrandedSleepRecord')
  ipcMain.handle(
    'worktrees:retireStrandedSleepRecord',
    async (_event, args: { worktreeId?: unknown; paneKey?: unknown }) => {
      if (typeof args?.worktreeId !== 'string' || typeof args?.paneKey !== 'string') {
        throw new Error('A worktree id and pane key are required')
      }
      await runtime.retireStrandedSleepRecord(args.worktreeId, args.paneKey)
    }
  )
}
