// ORCA-1718 stand-in: the two explorer types upstream's copies name; our explorer keeps its own tree types.
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'

export type FileExplorerOperationOwner =
  | { kind: 'local' }
  | { kind: 'ssh'; connectionId: string }
  | {
      kind: 'runtime'
      environmentId: string
      executionHostId: ExecutionHostId
      /** An agent's folder shared with this account: read here, changed only by its owner. */
      readOnly?: true
    }
  | { kind: 'unresolved' }

export type TreeNode = {
  name: string
  path: string
  relativePath: string
  isDirectory: boolean
  isSymlink?: boolean
  /** Inferred from an opened link, not the parent's latest host listing. */
  isDirectoryFromOpenedLink?: boolean
  depth: number
  /** Listed through a folder link that leads out of the project, so it opens by absolute path. */
  outsideProject?: true
  /** Host snapshot that produced this node. Destructive actions fail closed without it. */
  operationOwner?: FileExplorerOperationOwner
}
