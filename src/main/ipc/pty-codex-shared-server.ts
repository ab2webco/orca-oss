import { ipcMain } from 'electron'
import { isRemoteRuntimePtyId } from '../../shared/remote-runtime/remote-runtime-pty-id'
import { parseAppSshPtyId } from '../../shared/remote-runtime/ssh/ssh-pty-id'
import type { CodexSharedServerStatus } from '../../shared/agent-launch/startup/codex-shared-server-command'
import { isPaneCodexOnSharedServer, resolveCodexPaneHome } from '../codex/codex-shared-server-pane'
import {
  disableCodexSharedServerAutoStart,
  stopCodexSharedServer
} from '../codex/codex-shared-server-fix'
import type { PtyProcessInfo } from '../providers/pty-process-info'

export type PtyCodexSharedServerDeps = {
  /** SSH connection id that owns the pty; null or undefined means this computer. */
  getPtyConnectionId: (ptyId: string) => string | null | undefined
  hasPtyProvider: (ptyId: string) => boolean
  listProviderProcesses: (ptyId: string) => Promise<PtyProcessInfo[]>
}

export async function findLocalPaneRootPid(
  deps: PtyCodexSharedServerDeps,
  id: unknown
): Promise<number | null> {
  // WSL and SSH Codex state belongs to the host that runs it, not this computer's ~/.codex.
  if (
    typeof id !== 'string' ||
    isRemoteRuntimePtyId(id) ||
    parseAppSshPtyId(id) ||
    deps.getPtyConnectionId(id) ||
    !deps.hasPtyProvider(id)
  ) {
    return null
  }
  const session = (await deps.listProviderProcesses(id)).find((candidate) => candidate.id === id)
  return session?.rootProcessId !== undefined && !session.wslDistro ? session.rootProcessId : null
}

function handleLocalPane<T>(
  deps: PtyCodexSharedServerDeps,
  channel: string,
  run: (id: string, rootPid: number) => Promise<T>,
  refused: T
): void {
  // Why: registerPtyHandlers runs again when the window is re-created.
  ipcMain.removeHandler(channel)
  ipcMain.handle(channel, async (_event, args: { id: string }): Promise<T> => {
    try {
      const rootPid = await findLocalPaneRootPid(deps, args?.id)
      return rootPid === null ? refused : await run(args.id, rootPid)
    } catch {
      return refused
    }
  })
}

/** Runs a fix command against the pane's own CODEX_HOME, never a guessed one. */
function runForPaneHome(fix: (codexHome: string) => Promise<boolean>) {
  return async (id: string): Promise<boolean> => {
    const codexHome = resolveCodexPaneHome(id)
    return codexHome ? await fix(codexHome) : false
  }
}

// Only a visible Codex pane asks, on a short ladder; keep this argv read off cadence polling.
export function registerPtyCodexSharedServerHandlers(deps: PtyCodexSharedServerDeps): void {
  handleLocalPane(
    deps,
    'pty:isCodexOnSharedServer',
    async (id, rootPid): Promise<CodexSharedServerStatus> =>
      (await isPaneCodexOnSharedServer(id, rootPid))
        ? { joined: true, openedBeforeWrapper: false }
        : { joined: false },
    { joined: false }
  )
  handleLocalPane(
    deps,
    'pty:disableCodexSharedServerAutoStart',
    runForPaneHome(disableCodexSharedServerAutoStart),
    false
  )
  handleLocalPane(deps, 'pty:stopCodexSharedServer', runForPaneHome(stopCodexSharedServer), false)
}
