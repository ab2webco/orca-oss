import { beforeEach, describe, expect, it, vi } from 'vitest'

const { handleMock, getDaemonProviderMock } = vi.hoisted(() => ({
  handleMock: vi.fn(),
  getDaemonProviderMock: vi.fn()
}))

vi.mock('electron', () => ({ ipcMain: { handle: handleMock, removeHandler: vi.fn() } }))
vi.mock('../daemon/daemon-init', () => ({
  getDaemonProvider: getDaemonProviderMock,
  restartDaemon: vi.fn(),
  getCurrentDaemonMacTccAttributionHealth: vi.fn(),
  getCurrentDaemonStaleBundleNoticeStatus: vi.fn()
}))
vi.mock('../daemon/daemon-stale-bundle-notice', () => ({ dismissStaleBundleNotice: vi.fn() }))

type Handler = () => Promise<{ members: { sessionId: string; name: string }[] }>

async function liveMembersHandler(runtime?: { liveMemberSessions: () => Promise<unknown[]> }) {
  vi.resetModules()
  handleMock.mockClear()
  const { registerDaemonManagementHandlers } = await import('./pty-management')
  registerDaemonManagementHandlers(runtime as never)
  const call = handleMock.mock.calls.find(([channel]) => channel === 'pty:management:liveMembers')
  return call?.[1] as Handler
}

describe('pty:management:liveMembers (ORCA-1766)', () => {
  beforeEach(() => {
    // The daemon runs only s1; s2 belongs to a member whose terminal already closed.
    getDaemonProviderMock.mockReturnValue({
      protocolVersion: 5,
      listSessions: async () => [{ sessionId: 's1' }]
    })
  })

  it('answers with the runtime members whose session the daemon still runs', async () => {
    const handler = await liveMembersHandler({
      liveMemberSessions: async () => [
        { sessionId: 's1', name: 'ORCA-1766' },
        { sessionId: 's2', name: 'gone' }
      ]
    })
    await expect(handler()).resolves.toEqual({
      members: [{ sessionId: 's1', name: 'ORCA-1766' }]
    })
  })

  it('answers with no members when no runtime was passed', async () => {
    const handler = await liveMembersHandler(undefined)
    await expect(handler()).resolves.toEqual({ members: [] })
  })
})
