import { app, ipcMain, type IpcMainInvokeEvent } from 'electron'
import type {
  AgentSessionAttachmentPathUploadResult,
  AgentSessionAttachmentUploadTarget
} from '../../shared/agent-session/agent-session-attachments'
import { resolveEnvironment } from '../../shared/runtime-environment-store'
import {
  uploadPathsToAgentSessionAttachments,
  type AttachmentStoreCall,
  type AttachmentUploadProgress
} from './agent-session-attachment-upload'
import { isRuntimeEnvironmentManuallyDisconnected } from './runtime-environment-connectivity-handlers'
import { callRuntimeEnvironment } from './runtime-environment-transport-routing'

const ATTACHMENT_CALL_TIMEOUT_MS = 30_000
const UPLOAD_PROGRESS_THROTTLE_MS = 250
export const ATTACHMENT_UPLOAD_PROGRESS_CHANNEL = 'agentSessionAttachment:uploadProgress'

type UploadArgs = AgentSessionAttachmentUploadTarget & { paths: string[]; requestId?: string }

/** In-flight requests a window may cancel, keyed by the window so one cannot cancel another's. */
const inFlightBySender = new Map<number, Map<string, { cancelled: boolean }>>()

function requestsOf(senderId: number): Map<string, { cancelled: boolean }> {
  const requests = inFlightBySender.get(senderId) ?? new Map<string, { cancelled: boolean }>()
  inFlightBySender.set(senderId, requests)
  return requests
}

function storeCall(userDataPath: string, environmentId: string, args: UploadArgs) {
  const call: AttachmentStoreCall = async (method, params) => {
    if (isRuntimeEnvironmentManuallyDisconnected(environmentId)) {
      throw new Error('Runtime environment is manually disconnected.')
    }
    const response = await callRuntimeEnvironment(
      userDataPath,
      environmentId,
      method,
      params,
      ATTACHMENT_CALL_TIMEOUT_MS,
      args.expectedEnvironmentPairingRevision,
      undefined,
      // Re-pairing or a replaced server between chunks aborts the upload.
      { expectedEnvironmentRuntimeId: args.expectedEnvironmentRuntimeId }
    )
    if (!response.ok) {
      throw new Error(response.error.message || response.error.code)
    }
    return response.result
  }
  return call
}

function progressSender(event: IpcMainInvokeEvent, requestId: string) {
  const lastSentAt = new Map<string, number>()
  return (progress: AttachmentUploadProgress): void => {
    const now = Date.now()
    const previous = lastSentAt.get(progress.sourcePath)
    const midway = progress.sentBytes > 0 && progress.sentBytes < progress.totalBytes
    if (
      event.sender.isDestroyed() ||
      (midway && previous !== undefined && now - previous < UPLOAD_PROGRESS_THROTTLE_MS)
    ) {
      return
    }
    lastSentAt.set(progress.sourcePath, now)
    event.sender.send(ATTACHMENT_UPLOAD_PROGRESS_CHANNEL, { requestId, ...progress })
  }
}

/** Upstream's upload of dropped files into a paired host's chat store, with progress and cancel. */
export function registerAgentSessionAttachmentUploadHandlers(
  getUserDataPath: () => string = () => app.getPath('userData')
): void {
  ipcMain.handle(
    'fs:uploadPathsToAgentSessionAttachments',
    async (event, args: UploadArgs): Promise<AgentSessionAttachmentPathUploadResult> => {
      const userDataPath = getUserDataPath()
      const environmentId = resolveEnvironment(userDataPath, args.environmentId).id
      const request = { cancelled: false }
      if (args.requestId) {
        requestsOf(event.sender.id).set(args.requestId, request)
      }
      try {
        return await uploadPathsToAgentSessionAttachments({
          call: storeCall(userDataPath, environmentId, args),
          sessionId: args.sessionId,
          paths: args.paths,
          isCancelled: () => request.cancelled || event.sender.isDestroyed(),
          ...(args.requestId ? { onProgress: progressSender(event, args.requestId) } : {})
        })
      } finally {
        const requests = inFlightBySender.get(event.sender.id)
        if (args.requestId && requests?.get(args.requestId) === request) {
          requests.delete(args.requestId)
          if (requests.size === 0) {
            inFlightBySender.delete(event.sender.id)
          }
        }
      }
    }
  )
  ipcMain.handle('fs:abortAgentSessionAttachmentUpload', (event, args: { requestId?: unknown }) => {
    if (typeof args?.requestId !== 'string') {
      return
    }
    const request = inFlightBySender.get(event.sender.id)?.get(args.requestId)
    if (request) {
      request.cancelled = true
    }
  })
}
