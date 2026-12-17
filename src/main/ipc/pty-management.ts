import { ipcMain } from 'electron'
import { onlyLiveSessions } from '../runtime/orchestrator-game-live-members'
import { DaemonPtyRouter } from '../daemon/daemon-pty-router'
import { DegradedDaemonPtyProvider } from '../daemon/degraded-daemon-pty-provider'
import type { DaemonPtyAdapter } from '../daemon/daemon-pty-adapter'
import {
  getCurrentDaemonMacTccAttributionHealth,
  getCurrentDaemonStaleBundleNoticeStatus,
  getDaemonProvider,
  restartDaemon
} from '../daemon/daemon-init'
import type { MacDaemonTccAttributionHealth } from '../daemon/daemon-tcc-attribution'
import { dismissStaleBundleNotice } from '../daemon/daemon-stale-bundle-notice'
import type { DaemonStaleBundleNoticeStatus } from '../daemon/daemon-stale-bundle-notice'
import type { DaemonSessionInfo } from '../daemon/types'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'

type LiveMemberSession = { sessionId: string; name: string }

// Why: poll past the daemon's 5s SIGTERM→SIGKILL ladder (KILL_TIMEOUT_MS in session.ts), else slow-exiting shells falsely look "refused".
const MAX_POLL_ATTEMPTS = 65
const POLL_INTERVAL_MS = 100

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function getDaemonAdapters(): DaemonPtyAdapter[] {
  const provider = getDaemonProvider()
  if (!provider) {
    return []
  }
  if (provider instanceof DaemonPtyRouter || provider instanceof DegradedDaemonPtyProvider) {
    return [...provider.getAllAdapters()]
  }
  return [provider]
}

// Why: surface degraded mode (daemon alive but cannot spawn fresh PTYs) so the UI can warn new terminals lack persistence.
function isDaemonDegraded(): boolean {
  const provider = getDaemonProvider()
  return (
    provider instanceof DegradedDaemonPtyProvider &&
    provider.routesFreshSpawnsToLocalProvider === true
  )
}

async function collectSessions(adapters: DaemonPtyAdapter[]): Promise<DaemonSessionInfo[]> {
  const results = await Promise.allSettled(
    adapters.map(async (adapter) => {
      const sessions = await adapter.listSessions()
      return sessions.map<DaemonSessionInfo>((s) => ({
        ...s,
        protocolVersion: adapter.protocolVersion
      }))
    })
  )
  return results.flatMap((r) => (r.status === 'fulfilled' ? r.value : []))
}

export function registerDaemonManagementHandlers(
  runtime?: Pick<OrcaRuntimeService, 'liveMemberSessions'>
): void {
  ipcMain.removeHandler('pty:management:listSessions')
  ipcMain.removeHandler('pty:management:killAll')
  ipcMain.removeHandler('pty:management:killOne')
  ipcMain.removeHandler('pty:management:restart')
  ipcMain.removeHandler('pty:management:liveMembers')
  ipcMain.removeHandler('pty:management:macTccAttribution')
  ipcMain.removeHandler('pty:management:staleBundleNotice')
  ipcMain.removeHandler('pty:management:dismissStaleBundleNotice')

  // Why: lets Settings warn that macOS privacy grants no longer reach daemon terminals (STA-3491).
  ipcMain.handle(
    'pty:management:macTccAttribution',
    async (): Promise<{ health: MacDaemonTccAttributionHealth }> => {
      try {
        return { health: await getCurrentDaemonMacTccAttributionHealth() }
      } catch {
        return { health: 'unknown' }
      }
    }
  )

  ipcMain.handle(
    'pty:management:listSessions',
    async (): Promise<{ sessions: DaemonSessionInfo[]; degraded: boolean }> => {
      const sessions = await collectSessions(getDaemonAdapters())
      return { sessions, degraded: isDaemonDegraded() }
    }
  )

  // Why: tears down sessions across all adapters (current + legacy); daemon processes survive. See docs/daemon-staleness-ux.md §Phase 1.
  ipcMain.handle(
    'pty:management:killAll',
    async (): Promise<{
      killedCount: number
      remainingCount: number
      killedSessionIds: string[]
    }> => {
      const adapters = getDaemonAdapters()
      // Why: snapshot session IDs up front so mid-kill respawns aren't counted as "remaining".
      const initial = await collectSessions(adapters)
      const initialIds = new Set(initial.map((s) => s.sessionId))
      const initialCount = initial.length

      if (initialCount === 0) {
        return { killedCount: 0, remainingCount: 0, killedSessionIds: [] }
      }

      // Why: no retry — session.kill() is idempotent and runs its own kill ladder; allSettled so one rejection doesn't abort the rest.
      await Promise.allSettled(
        initial.map(async (session) => {
          // Why: assumes PROTOCOL_VERSION stays distinct from PREVIOUS_DAEMON_PROTOCOL_VERSIONS (types.ts), else legacy sessions misroute here.
          const owner = adapters.find((a) => a.protocolVersion === session.protocolVersion)
          if (!owner) {
            return
          }
          // Why: immediate=true only matters to legacy/future adapters; swallow rejections since remainingCount reports stuck sessions.
          await owner.shutdown(session.sessionId, { immediate: true }).catch(() => {})
        })
      )

      // Why: count only the initial-snapshot intersection so renderer respawns mid-kill aren't counted as remaining.
      let remainingOriginalCount = initialCount
      let remainingOriginalIds = initialIds
      for (let attempt = 0; attempt < MAX_POLL_ATTEMPTS; attempt += 1) {
        await sleep(POLL_INTERVAL_MS)
        const current = await collectSessions(adapters)
        remainingOriginalIds = new Set(
          current
            .filter((session) => initialIds.has(session.sessionId))
            .map((session) => session.sessionId)
        )
        remainingOriginalCount = remainingOriginalIds.size
        if (remainingOriginalCount === 0) {
          break
        }
      }

      const killedCount = initialCount - remainingOriginalCount
      return {
        killedCount,
        remainingCount: remainingOriginalCount,
        killedSessionIds: [...initialIds].filter(
          (sessionId) => !remainingOriginalIds.has(sessionId)
        )
      }
    }
  )

  ipcMain.handle(
    'pty:management:killOne',
    async (_event, args: { sessionId: string }): Promise<{ success: boolean }> => {
      if (typeof args?.sessionId !== 'string' || args.sessionId.length === 0) {
        return { success: false }
      }
      const adapters = getDaemonAdapters()
      const sessions = await collectSessions(adapters)
      const match = sessions.find((s) => s.sessionId === args.sessionId)
      if (!match) {
        return { success: false }
      }
      const owner = adapters.find((a) => a.protocolVersion === match.protocolVersion)
      if (!owner) {
        return { success: false }
      }
      try {
        await owner.shutdown(args.sessionId, { immediate: true })
        return { success: true }
      } catch {
        return { success: false }
      }
    }
  )

  // Why: a restart closes every terminal, so its confirmation names the members it would stop (ORCA-1766).
  ipcMain.handle(
    'pty:management:liveMembers',
    async (): Promise<{ members: LiveMemberSession[] }> => {
      const live = new Set((await collectSessions(getDaemonAdapters())).map((s) => s.sessionId))
      return { members: onlyLiveSessions((await runtime?.liveMemberSessions()) ?? [], live) }
    }
  )

  ipcMain.handle('pty:management:restart', async (): Promise<{ success: boolean }> => {
    try {
      await restartDaemon()
      return { success: true }
    } catch (err) {
      console.error('[pty:management] restart failed', err)
      return { success: false }
    }
  })

  // Why: lets the renderer surface the "restart to apply terminal fixes" notice (ORCA-534).
  ipcMain.handle(
    'pty:management:staleBundleNotice',
    async (): Promise<DaemonStaleBundleNoticeStatus> => {
      try {
        return await getCurrentDaemonStaleBundleNoticeStatus()
      } catch {
        return { stale: false }
      }
    }
  )

  ipcMain.handle(
    'pty:management:dismissStaleBundleNotice',
    async (
      _event,
      args: { pid: number; startedAtMs: number | null }
    ): Promise<{
      success: boolean
    }> => {
      if (typeof args?.pid !== 'number') {
        return { success: false }
      }
      dismissStaleBundleNotice(
        args.pid,
        typeof args.startedAtMs === 'number' ? args.startedAtMs : null
      )
      return { success: true }
    }
  )
}
