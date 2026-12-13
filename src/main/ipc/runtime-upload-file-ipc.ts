import { app, ipcMain } from 'electron'
import { resolveEnvironment } from '../../shared/runtime-environment-store'
import type { RuntimeUploadFileStreamRequest } from '../../shared/file-import/runtime-upload-staging-contract'
import { isRuntimeEnvironmentManuallyDisconnected } from './runtime-environment-connectivity-handlers'
import { callRuntimeEnvironment } from './runtime-environment-transport-routing'
import { streamExternalFileToRuntime } from './runtime-upload-file-stream'

export const MANUALLY_DISCONNECTED_UPLOAD_MESSAGE = 'Runtime environment is manually disconnected.'

/** Main owns the file handle and the host socket; the window keeps commit and rollback. */
export function registerRuntimeUploadFileHandler(
  getUserDataPath: () => string = () => app.getPath('userData')
): void {
  ipcMain.handle(
    'fs:uploadExternalFileToRuntime',
    async (event, args: RuntimeUploadFileStreamRequest): Promise<{ byteLength: number }> => {
      const userDataPath = getUserDataPath()
      const environmentId = resolveEnvironment(userDataPath, args.environmentId).id
      return streamExternalFileToRuntime(
        args,
        async (method, params, timeoutMs) => {
          // A manual disconnect between slices stops the upload, as it stops any other call.
          if (isRuntimeEnvironmentManuallyDisconnected(environmentId)) {
            throw new Error(MANUALLY_DISCONNECTED_UPLOAD_MESSAGE)
          }
          return callRuntimeEnvironment(
            userDataPath,
            environmentId,
            method,
            params,
            timeoutMs,
            args.expectedEnvironmentPairingRevision,
            undefined,
            { expectedEnvironmentRuntimeId: args.expectedEnvironmentRuntimeId, wake: true }
          )
        },
        () => event.sender.isDestroyed()
      )
    }
  )
}
