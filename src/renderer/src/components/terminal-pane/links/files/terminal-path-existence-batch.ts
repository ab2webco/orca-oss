// ORCA-1718 stand-in: checks each path the way our terminal hover does, without upstream's request batching.
import type { RuntimeFileOperationArgs } from '@/runtime/files/runtime-file-client-types'
import { runtimePathExists } from '@/runtime/runtime-file-client'
import { toOurFileContext } from '../../host-files/terminal-file-path-mapping'

export function createTerminalPathExistenceBatch(): (
  context: RuntimeFileOperationArgs,
  path: string,
  remote: boolean
) => Promise<boolean> {
  return (context, path, remote) =>
    context.connectionId || remote
      ? runtimePathExists(toOurFileContext(context), path)
      : window.api.shell.pathExists(path)
}
