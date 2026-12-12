// ORCA-1718 stand-in: a link's file context comes from our terminal file routing, in upstream's shape.
import {
  getTerminalFileContext as getOurTerminalFileContext,
  mapTerminalFilePath,
  terminalLinkWslDistro
} from '@/components/terminal-pane/terminal-file-open-routing'
import type { RuntimeFileOperationArgs as OurRuntimeFileOperationArgs } from '@/runtime/runtime-file-client'
import { runtimeTargetForOwnerEnvironment } from '@/runtime/rpc/targets/runtime-client-target'
import type { RuntimeFileOperationArgs } from '@/runtime/files/runtime-file-client-types'
import { parseWslUncPath } from '../../../../../shared/file-access/wsl-paths'

export { mapTerminalFilePath, terminalLinkWslDistro }

export type TerminalFileContext = RuntimeFileOperationArgs & {
  /** False when no single owner names the terminal's host; file operations must refuse, not go local. */
  sourceHostResolved: boolean
}

export function shouldOpenTerminalFileWithSystemDefault(fileContext: TerminalFileContext): boolean {
  return (
    fileContext.sourceHostResolved &&
    !fileContext.connectionId &&
    !(fileContext.target.kind === 'environment' && Boolean(fileContext.worktreeId))
  )
}

// Why always resolved: our worktrees have one owner each, so there is no ambiguous host to refuse.
export function getTerminalFileContext(
  worktreeId: string,
  worktreePath: string,
  runtimeEnvironmentId?: string | null
): TerminalFileContext {
  const ours = getOurTerminalFileContext(worktreeId, worktreePath, runtimeEnvironmentId)
  return {
    target: runtimeTargetForOwnerEnvironment(ours.settings?.activeRuntimeEnvironmentId ?? null),
    worktreeId: ours.worktreeId,
    worktreePath: ours.worktreePath,
    ...(ours.connectionId ? { connectionId: ours.connectionId } : {}),
    sourceHostResolved: true
  }
}

/** Our runtime file client's context for an upstream-shaped one. */
export function toOurFileContext(context: RuntimeFileOperationArgs): OurRuntimeFileOperationArgs {
  return {
    settings: {
      activeRuntimeEnvironmentId:
        context.target.kind === 'environment' ? context.target.environmentId : null
    },
    worktreeId: context.worktreeId,
    worktreePath: context.worktreePath,
    ...(context.connectionId ? { connectionId: context.connectionId } : {})
  }
}

/** The WSL distro a workspace's paths live in; `null` from the pane runtime means none. */
export function terminalPathWslDistro(
  worktreePath: string,
  wslDistro?: string | null
): string | null {
  return wslDistro === null
    ? null
    : wslDistro?.trim() || parseWslUncPath(worktreePath)?.distro || null
}
