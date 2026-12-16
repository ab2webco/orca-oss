import { recognizeAgentProcessFromCommandLine } from '../../shared/agent-status/process/agent-process-recognition'
import { codexCommandLineJoinsSharedServer } from '../../shared/agent-launch/startup/codex-shared-server-command'
import { getProcessTableSnapshot, type ProcessTableRow } from '../../shared/process-table-snapshot'
import { getSystemCodexHomePath } from './codex-home-paths'
import { getCodexPaneAccount } from './codex-pane-account-registry'
import { probeCodexSharedServer } from './codex-shared-server-probe'

type ProcessRow = Pick<ProcessTableRow, 'pid' | 'ppid' | 'command'>

/** The outermost Codex under the pane's shell carries the argv; its children may include a shared server. */
export function findPaneCodexCommand(rows: readonly ProcessRow[], rootPid: number): string | null {
  const childrenByParent = new Map<number, ProcessRow[]>()
  for (const row of rows) {
    const children = childrenByParent.get(row.ppid) ?? []
    children.push(row)
    childrenByParent.set(row.ppid, children)
  }
  // Breadth first, so the first match is the outermost launcher.
  let level = childrenByParent.get(rootPid) ?? []
  const seen = new Set<number>([rootPid])
  while (level.length > 0) {
    const next: ProcessRow[] = []
    for (const row of level) {
      if (seen.has(row.pid)) {
        continue
      }
      seen.add(row.pid)
      if (
        recognizeAgentProcessFromCommandLine(row.command, { includeHeadlessOneShot: true })
          ?.agent === 'codex'
      ) {
        return row.command
      }
      next.push(...(childrenByParent.get(row.pid) ?? []))
    }
    level = next
  }
  return null
}

/** Launch-time home only; later shell exports are not observed. */
export function resolveCodexPaneHome(ptyId: string): string | null {
  const record = getCodexPaneAccount(ptyId)
  if (record?.selectionKey !== 'host') {
    return null
  }
  // Only real-home panes are probed: a mirrored, account or WSL home could name the wrong server.
  return record.homeRoute === 'real-home' ? getSystemCodexHomePath() : null
}

export async function isPaneCodexOnSharedServer(
  ptyId: string,
  rootPid: number,
  readRows: () => Promise<readonly ProcessRow[]> = getProcessTableSnapshot
): Promise<boolean> {
  const codexHome = resolveCodexPaneHome(ptyId)
  // The process table comes from `ps`, which Windows does not have.
  if (!codexHome || process.platform === 'win32') {
    return false
  }
  const command = findPaneCodexCommand(await readRows(), rootPid)
  return (
    command !== null &&
    codexCommandLineJoinsSharedServer(command) &&
    (await probeCodexSharedServer(codexHome)) === 'live'
  )
}
