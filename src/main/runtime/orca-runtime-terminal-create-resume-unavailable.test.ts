import { describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from './orca-runtime'

vi.mock('electron', () => ({
  BrowserWindow: { fromId: vi.fn(() => null) },
  webContents: { fromId: vi.fn(() => null) },
  ipcMain: {
    on: vi.fn(),
    removeListener: vi.fn()
  },
  app: { getPath: vi.fn(() => '/tmp') }
}))

function runtimeSpawning(result: Record<string, unknown>): OrcaRuntimeService {
  const runtime = new OrcaRuntimeService()
  const internals = runtime as unknown as {
    resolveTerminalWorkspaceLaunchScope: (selector: string) => Promise<unknown>
  }
  vi.spyOn(internals, 'resolveTerminalWorkspaceLaunchScope').mockResolvedValue({
    id: 'wt-1',
    path: '/repo/app',
    connectionId: null,
    repo: null,
    folderWorkspace: null
  })
  runtime.setPtyController({
    spawn: vi.fn().mockResolvedValue(result),
    write: () => true,
    kill: () => true,
    getForegroundProcess: async () => null
  })
  return runtime
}

const RESUME = {
  command: "claude --resume 'sess-lead'",
  launchAgent: 'claude' as const,
  resumeProviderSession: { key: 'session_id' as const, id: 'sess-lead' }
}

// Why (ORCA-1292): a paired client's restore that yielded opened a plain shell with no notice.
describe('terminal.create reply when the host drops a resume', () => {
  it('tells the client the resume was dropped', async () => {
    const runtime = runtimeSpawning({ id: 'pty-1', agentResumeUnavailable: true })

    await expect(runtime.createTerminal('id:wt-1', RESUME)).resolves.toMatchObject({
      ptyId: 'pty-1',
      agentResumeUnavailable: true
    })
  })

  it('says nothing when the resume ran', async () => {
    const runtime = runtimeSpawning({ id: 'pty-1' })

    const created = await runtime.createTerminal('id:wt-1', RESUME)

    expect(created.ptyId).toBe('pty-1')
    expect(created).not.toHaveProperty('agentResumeUnavailable')
  })
})
