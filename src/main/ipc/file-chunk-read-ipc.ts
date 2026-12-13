import { ipcMain } from 'electron'
import type { LocalFileAccess } from '../../shared/file-access/local-file-access'
import { validateFileRangeRequest } from '../../shared/file-content/file-range-read'
import type { RuntimeFileReadChunkResult } from '../../shared/file-content/runtime-file-read'
import { readLocalFileRange } from '../filesystem/local-file-io/local-file-range-read'
import type { Store } from '../persistence'
import { resolveReadPathForAccess } from './user-named-file-path'

export type FileChunkReadRequest = {
  filePath: string
  connectionId?: string
  access?: LocalFileAccess
  offset: number
  length: number
}

/** One page of a local file, as upstream's paged reads ask (an attachment's photo before conversion). */
export async function readFileChunkForRenderer(
  args: FileChunkReadRequest,
  store: Store
): Promise<RuntimeFileReadChunkResult> {
  validateFileRangeRequest(args.offset, args.length)
  if (args.connectionId) {
    throw new Error('Reading part of a file over SSH is not available in this build.')
  }
  return readLocalFileRange(
    await resolveReadPathForAccess(args.filePath, args.access, store),
    args.offset,
    args.length
  )
}

export function registerFileChunkReadHandler(store: Store): void {
  ipcMain.removeHandler('fs:readFileChunk')
  ipcMain.handle('fs:readFileChunk', (_event, args: FileChunkReadRequest) =>
    readFileChunkForRenderer(args, store)
  )
}
