import { constants } from 'node:fs'
import { lstat, open } from 'node:fs/promises'
import { basename, extname, resolve } from 'node:path'
import {
  AGENT_SESSION_ATTACHMENT_CHUNK_BYTES,
  AGENT_SESSION_ATTACHMENT_MAX_BYTES,
  agentSessionAttachmentUploadDestination,
  type AgentSessionAttachmentPathUploadResult,
  type AgentSessionAttachmentUploadCommitResult,
  type AgentSessionAttachmentUploadStartResult
} from '../../shared/agent-session/agent-session-attachments'
import { detectImageFileSignature } from '../../shared/file-content/image-file-signature'
import type { ImportSkipReason } from '../../shared/file-import/filesystem-import-result'
import type { StagedRuntimeUploadFileIdentity } from '../../shared/file-import/runtime-upload-staging-contract'
import { streamStagedFileSlices } from './runtime-upload-file-stream'

const MEGABYTE = 1024 * 1024

/** One `agentSessionAttachment.*` call on the chat's host; it rejects with the host's refusal. */
export type AttachmentStoreCall = (method: string, params: unknown) => Promise<unknown>

export type AttachmentUploadProgress = { sourcePath: string; sentBytes: number; totalBytes: number }

type StagedAttachment =
  | { status: 'staged'; name: string; identity: StagedRuntimeUploadFileIdentity }
  | { status: 'skipped'; reason: ImportSkipReason }

function errnoCode(error: unknown): string | undefined {
  return error && typeof error === 'object' && 'code' in error ? String(error.code) : undefined
}

/** A file's identity, and its name with an image suffix when it has none, so agents know it. */
async function stageAttachment(sourcePath: string): Promise<StagedAttachment> {
  const path = resolve(sourcePath)
  let stat: Awaited<ReturnType<typeof lstat>>
  try {
    stat = await lstat(path)
  } catch (error) {
    const code = errnoCode(error)
    if (code === 'ENOENT') {
      return { status: 'skipped', reason: 'missing' }
    }
    if (code === 'EACCES' || code === 'EPERM') {
      return { status: 'skipped', reason: 'permission-denied' }
    }
    throw error
  }
  if (stat.isSymbolicLink()) {
    return { status: 'skipped', reason: 'symlink' }
  }
  if (!stat.isFile()) {
    return { status: 'skipped', reason: 'unsupported' }
  }
  const identity = {
    byteLength: stat.size,
    inode: stat.ino,
    deviceId: stat.dev,
    modifiedAtMs: stat.mtimeMs
  }
  const name = basename(path)
  if (extname(name) !== '') {
    return { status: 'staged', name, identity }
  }
  const handle = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0))
  try {
    const head = Buffer.alloc(64)
    const { bytesRead } = await handle.read(head, 0, head.byteLength, 0)
    const extension = detectImageFileSignature(head.subarray(0, bytesRead))?.extension
    return { status: 'staged', name: extension ? `${name}.${extension}` : name, identity }
  } finally {
    await handle.close()
  }
}

async function uploadOne(
  call: AttachmentStoreCall,
  sessionId: string,
  sourcePath: string,
  staged: Extract<StagedAttachment, { status: 'staged' }>,
  isCancelled: () => boolean,
  onProgress?: (sentBytes: number, totalBytes: number) => void
): Promise<string> {
  const totalBytes = staged.identity.byteLength
  const { uploadId } = (await call('agentSessionAttachment.uploadStart', {
    ...agentSessionAttachmentUploadDestination(sessionId),
    name: staged.name,
    byteLength: totalBytes
  })) as AgentSessionAttachmentUploadStartResult
  onProgress?.(0, totalBytes)
  try {
    await streamStagedFileSlices({
      sourceRootPath: sourcePath,
      entryRelativePath: '',
      expected: staged.identity,
      maxFileBytes: AGENT_SESSION_ATTACHMENT_MAX_BYTES,
      tooLarge: (name) => tooLargeReason(name, totalBytes),
      sliceBytes: AGENT_SESSION_ATTACHMENT_CHUNK_BYTES,
      isCancelled,
      writeSlice: async (bytes, offset) => {
        await call('agentSessionAttachment.uploadAppend', {
          uploadId,
          offset,
          contentBase64: bytes.toString('base64')
        })
        onProgress?.(Math.min(totalBytes, offset + bytes.byteLength), totalBytes)
      }
    })
    const stored = (await call('agentSessionAttachment.uploadCommit', {
      uploadId
    })) as AgentSessionAttachmentUploadCommitResult
    return stored.path
  } catch (error) {
    // The host frees the upload's slot and part file only when told.
    await call('agentSessionAttachment.uploadAbort', { uploadId }).catch(() => {})
    throw error
  }
}

function tooLargeReason(name: string, byteLength: number): string {
  const size = (bytes: number) => `${Math.round((bytes / MEGABYTE) * 10) / 10} MB`
  return `'${name}' is ${size(byteLength)}, over the ${size(AGENT_SESSION_ATTACHMENT_MAX_BYTES)} chat attachment limit`
}

/**
 * Upstream's upload of dropped files into a paired host's chat store, one file at a time through
 * agentSessionAttachment.uploadStart/Append/Commit; results keep the input order, folders are
 * refused, and a cancel stops the batch.
 */
export async function uploadPathsToAgentSessionAttachments(args: {
  call: AttachmentStoreCall
  sessionId: string
  paths: readonly string[]
  isCancelled: () => boolean
  onProgress?: (progress: AttachmentUploadProgress) => void
}): Promise<AgentSessionAttachmentPathUploadResult> {
  const result: AgentSessionAttachmentPathUploadResult = { uploaded: [], skipped: [], failed: [] }
  for (const [sourceIndex, sourcePath] of args.paths.entries()) {
    if (args.isCancelled()) {
      throw new Error('Upload cancelled.')
    }
    try {
      const staged = await stageAttachment(sourcePath)
      if (staged.status === 'skipped') {
        result.skipped.push({ sourcePath, reason: staged.reason, sourceIndex })
        continue
      }
      if (staged.identity.byteLength > AGENT_SESSION_ATTACHMENT_MAX_BYTES) {
        const reason = tooLargeReason(basename(sourcePath), staged.identity.byteLength)
        result.failed.push({ sourcePath, reason, sourceIndex })
        continue
      }
      const path = await uploadOne(
        args.call,
        args.sessionId,
        sourcePath,
        staged,
        args.isCancelled,
        args.onProgress
          ? (sentBytes, totalBytes) => args.onProgress?.({ sourcePath, sentBytes, totalBytes })
          : undefined
      )
      result.uploaded.push({ sourcePath, path, sourceIndex })
    } catch (error) {
      if (args.isCancelled()) {
        throw error
      }
      const reason = error instanceof Error ? error.message : String(error)
      result.failed.push({ sourcePath, reason, sourceIndex })
    }
  }
  return result
}
