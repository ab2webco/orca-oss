import { constants, type Stats } from 'node:fs'
import { lstat, open, realpath } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type {
  RuntimeUploadFileStreamRequest,
  StagedRuntimeUploadFileIdentity
} from '../../shared/file-import/runtime-upload-staging-contract'
import type { RuntimeRpcResponse } from '../../shared/runtime-rpc-envelope'

// Base64 expands 384 KiB into the established 512 KiB wire chunk.
export const RUNTIME_UPLOAD_SLICE_BYTES = 384 * 1024
export const RUNTIME_UPLOAD_MAX_FILE_BYTES = 25 * 1024 * 1024
const RUNTIME_UPLOAD_CHUNK_TIMEOUT_MS = 30_000

export type RuntimeChunkCall = (
  method: 'files.writeBase64Chunk',
  params: Record<string, unknown>,
  timeoutMs: number
) => Promise<RuntimeRpcResponse<unknown>>

/**
 * Upstream's main-side upload: the window stages a dropped file's identity, then main streams its
 * bytes to the paired host one slice at a time, refusing a source that changed since staging.
 */
export async function streamExternalFileToRuntime(
  args: RuntimeUploadFileStreamRequest,
  call: RuntimeChunkCall,
  isCancelled: () => boolean
): Promise<{ byteLength: number }> {
  return streamStagedFileSlices({
    sourceRootPath: args.sourceRootPath,
    entryRelativePath: args.entryRelativePath,
    expected: args.expected,
    maxFileBytes: RUNTIME_UPLOAD_MAX_FILE_BYTES,
    tooLarge: (displayPath) => `'${displayPath}' is too large for remote import`,
    sliceBytes: RUNTIME_UPLOAD_SLICE_BYTES,
    isCancelled,
    writeSlice: async (bytes, offset) => {
      const response = await call(
        'files.writeBase64Chunk',
        {
          worktree: args.worktree,
          relativePath: args.relativePath,
          contentBase64: bytes.toString('base64'),
          append: offset > 0,
          expectedSshTargetId: args.expectedSshTargetId,
          expectedSshConnectionGeneration: args.expectedSshConnectionGeneration,
          expectedExecutionHostId: args.expectedExecutionHostId
        },
        RUNTIME_UPLOAD_CHUNK_TIMEOUT_MS
      )
      if (response.ok !== true) {
        throw new Error(response.error.message || response.error.code)
      }
    }
  })
}

export type StagedFileSliceStream = {
  /** Client-local path of the dropped source (file, or root of a dropped directory). */
  sourceRootPath: string
  /** Path of this file within the dropped directory; empty when the source is a file. */
  entryRelativePath: string
  expected: StagedRuntimeUploadFileIdentity
  maxFileBytes: number
  tooLarge: (displayPath: string) => string
  sliceBytes: number
  isCancelled: () => boolean
  /** One slice; `offset` is in source bytes. An empty file sends one empty slice. */
  writeSlice: (bytes: Buffer, offset: number) => Promise<void>
}

/** Reads a staged file slice by slice, refusing it if it is not the file staging saw. */
export async function streamStagedFileSlices(
  args: StagedFileSliceStream
): Promise<{ byteLength: number }> {
  const root = resolve(args.sourceRootPath)
  const sourcePath = args.entryRelativePath ? join(root, args.entryRelativePath) : root
  const displayPath = args.entryRelativePath || basename(args.sourceRootPath)
  const lstatResult = await lstat(sourcePath)
  if (lstatResult.isSymbolicLink()) {
    throw new Error(`Symlink not allowed in '${displayPath}'`)
  }
  if (!lstatResult.isFile()) {
    throw new Error(`Unsupported file type in '${displayPath}'`)
  }
  if (args.entryRelativePath) {
    await assertEntryInsideRoot(root, sourcePath, displayPath)
  }
  assertMatchesStagedIdentity(lstatResult, args.expected, displayPath)

  const handle = await open(sourcePath, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    const openedStat = await handle.stat()
    if (!openedStat.isFile() || !isSameFile(openedStat, lstatResult)) {
      throw new Error(`File changed during upload: '${displayPath}'`)
    }
    // The source can be swapped between lstat and open.
    assertMatchesStagedIdentity(openedStat, args.expected, displayPath)
    const totalBytes = openedStat.size
    if (totalBytes > args.maxFileBytes) {
      throw new Error(args.tooLarge(displayPath))
    }
    const send = async (bytes: Buffer, offset: number): Promise<void> => {
      if (args.isCancelled()) {
        throw new Error('Upload cancelled.')
      }
      await args.writeSlice(bytes, offset)
    }
    if (totalBytes === 0) {
      // An empty source still needs its destination created for the commit.
      await send(Buffer.alloc(0), 0)
    } else {
      const buffer = Buffer.allocUnsafe(Math.min(args.sliceBytes, totalBytes))
      let offset = 0
      while (offset < totalBytes) {
        const length = Math.min(buffer.byteLength, totalBytes - offset)
        const { bytesRead } = await handle.read(buffer, 0, length, offset)
        if (bytesRead === 0) {
          throw new Error(`File truncated during upload: '${displayPath}'`)
        }
        await send(buffer.subarray(0, bytesRead), offset)
        offset += bytesRead
      }
    }
    // mtime catches a same-size edit in place while the bytes were moving.
    const afterReadStat = await handle.stat()
    if (afterReadStat.mtimeMs !== openedStat.mtimeMs || !isSameFile(afterReadStat, openedStat)) {
      throw new Error(`File changed during upload: '${displayPath}'`)
    }
    return { byteLength: totalBytes }
  } finally {
    await handle.close()
  }
}

/** Some filesystems report zero inode or device; those are compared only when both sides have one. */
function assertMatchesStagedIdentity(
  observed: Stats,
  expected: StagedRuntimeUploadFileIdentity,
  displayPath: string
): void {
  const changed =
    observed.size !== expected.byteLength ||
    observed.mtimeMs !== expected.modifiedAtMs ||
    (expected.inode !== 0 && observed.ino !== 0 && observed.ino !== expected.inode) ||
    (expected.deviceId !== 0 && observed.dev !== 0 && observed.dev !== expected.deviceId)
  if (changed) {
    throw new Error(`File changed since it was staged: '${displayPath}'`)
  }
}

function isSameFile(a: Stats, b: Stats): boolean {
  return (
    a.size === b.size &&
    (a.ino === 0 || b.ino === 0 || a.ino === b.ino) &&
    (a.dev === 0 || b.dev === 0 || a.dev === b.dev)
  )
}

async function assertEntryInsideRoot(
  root: string,
  candidatePath: string,
  displayPath: string
): Promise<void> {
  const relativeToRoot = relative(await realpath(root), await realpath(candidatePath))
  // `..name` is a valid child; only `..` and `../…` escape.
  if (
    relativeToRoot !== '' &&
    (relativeToRoot === '..' || relativeToRoot.startsWith(`..${sep}`) || isAbsolute(relativeToRoot))
  ) {
    throw new Error(`Path escaped upload root during upload: '${displayPath}'`)
  }
}
