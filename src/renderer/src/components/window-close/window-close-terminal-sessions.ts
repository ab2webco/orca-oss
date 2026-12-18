import { useAppStore, type AppState } from '@/store'
import { isRemoteRuntimePtyId } from '@/runtime/runtime-terminal-inspection'
import { getRuntimeEnvironmentIdForWorktree } from '@/lib/worktree-runtime-owner'
import { buildTerminalTabRetirementPlans } from '@/store/slices/terminal-tab-retirement'
import { closeTerminalTab } from '../terminal/terminal-tab-actions'

export type WindowCloseTerminalTargets = {
  /** Local and SSH terminal tabs: the window close ends these. */
  tabIds: string[]
  ptyIds: string[]
  /** Paired-host panes keep working on their host whatever the user picks. */
  hasPairedHostTerminals: boolean
}

type WindowCloseTerminalState = Pick<AppState, 'tabsByWorktree' | 'ptyIdsByTabId'> &
  Parameters<typeof getRuntimeEnvironmentIdForWorktree>[0]

export function collectWindowCloseTerminalTargets(
  state: WindowCloseTerminalState
): WindowCloseTerminalTargets {
  const tabIds: string[] = []
  const ptyIds: string[] = []
  let hasPairedHostTerminals = false
  for (const [worktreeId, tabs] of Object.entries(state.tabsByWorktree)) {
    const pairedHost = getRuntimeEnvironmentIdForWorktree(state, worktreeId) !== null
    for (const tab of tabs) {
      const tabPtyIds = state.ptyIdsByTabId[tab.id] ?? []
      if (pairedHost || tabPtyIds.some(isRemoteRuntimePtyId)) {
        hasPairedHostTerminals = true
        continue
      }
      tabIds.push(tab.id)
      ptyIds.push(...tabPtyIds)
    }
  }
  return { tabIds, ptyIds, hasPairedHostTerminals }
}

/** How long the window X waits on one terminal's process probe before asking anyway. */
export const WINDOW_CLOSE_PROBE_WAIT_MS = 2_000

export async function hasRunningWindowCloseTerminals(
  ptyIds: readonly string[],
  deps: {
    hasChildProcesses?: (ptyId: string) => Promise<boolean>
    probeWaitMs?: number
  } = {}
): Promise<boolean> {
  const probe =
    deps.hasChildProcesses ?? ((ptyId: string) => window.api.pty.hasChildProcesses(ptyId))
  const waitMs = deps.probeWaitMs ?? WINDOW_CLOSE_PROBE_WAIT_MS
  const results = await Promise.all(
    ptyIds.map((ptyId) =>
      // Why a timeout counts as running: a stalled SSH relay answers only after 30 s, and
      // asking beats silently detaching sessions the user meant to end.
      Promise.race([
        probe(ptyId).catch(() => false),
        new Promise<boolean>((resolve) => setTimeout(() => resolve(true), waitMs))
      ])
    )
  )
  return results.some(Boolean)
}

/** How long the close waits on the kills before letting the window go anyway. */
export const WINDOW_CLOSE_KILL_WAIT_MS = 3_000

/**
 * Ends the window's local and SSH terminals the way a confirmed tab X does: every PTY
 * is killed and the tabs leave the session with their resume records, so neither the
 * reopened window nor the next + brings them back (ORCA-1806).
 */
export async function endWindowCloseTerminalSessions(
  tabIds: readonly string[],
  deps: {
    getState?: () => AppState
    closeTab?: typeof closeTerminalTab
    killPty?: (ptyId: string) => Promise<void>
    waitMs?: number
  } = {}
): Promise<void> {
  const getState = deps.getState ?? useAppStore.getState
  const closeTab = deps.closeTab ?? closeTerminalTab
  const killPty = deps.killPty ?? ((ptyId: string) => window.api.pty.kill(ptyId))
  const plans = buildTerminalTabRetirementPlans(getState(), tabIds)
  const kills: Promise<void>[] = []
  for (const tabId of tabIds) {
    // Why own the kills: the window may close the moment this resolves, so the close
    // waits on them instead of trusting closeTab's fire-and-forget teardown.
    for (const ptyId of plans.get(tabId)?.localOrSshPtyIds ?? []) {
      kills.push(Promise.resolve().then(() => killPty(ptyId)))
    }
    closeTab(tabId, {
      force: true,
      skipRunningProcessConfirm: true,
      captureRecentlyClosed: false,
      localPtyTeardownOwnedExternally: true
    })
  }
  await Promise.race([
    Promise.allSettled(kills),
    new Promise((resolve) => setTimeout(resolve, deps.waitMs ?? WINDOW_CLOSE_KILL_WAIT_MS))
  ])
}
