import { describe, expect, it, vi } from 'vitest'

const ipc = vi.hoisted(() => ({ handlers: new Map<string, (...args: unknown[]) => unknown>() }))
vi.mock('electron', () => ({
  ipcMain: {
    handle: (channel: string, handler: (...args: unknown[]) => unknown) =>
      ipc.handlers.set(channel, handler),
    removeHandler: vi.fn()
  }
}))

const { registerWorktreeSleepRecordHandler } = await import('./worktree-sleep-record-ipc')

describe('worktrees:retireStrandedSleepRecord', () => {
  it('asks the runtime to retire the record, and refuses a request without ids', async () => {
    const retireStrandedSleepRecord = vi.fn(async () => {})
    registerWorktreeSleepRecordHandler({ retireStrandedSleepRecord })
    const retire = ipc.handlers.get('worktrees:retireStrandedSleepRecord')!

    await retire({}, { worktreeId: 'r1::/wt', paneKey: 'tab-1:leaf-1' })
    await expect(retire({}, { worktreeId: 'r1::/wt' })).rejects.toThrow('pane key')

    expect(retireStrandedSleepRecord).toHaveBeenCalledExactlyOnceWith('r1::/wt', 'tab-1:leaf-1')
  })
})
