import { isAbsolute, resolve } from 'node:path'
import type { LocalFileAccess } from '../../shared/file-access/local-file-access'
import { extractUncShareHost } from '../../shared/file-access/unc-host'
import { isWindowsReservedDeviceName } from '../filesystem/windows-entry-name'
import type { Store } from '../persistence'
import {
  isDeviceNamespacePath,
  isNetworkSharePath
} from './filesystem/access/automatic-load-path-text'
import { isApprovedUncHost } from './filesystem/access/unc-host-approval'
import { PATH_ACCESS_DENIED_MESSAGE, resolveAuthorizedPath } from './filesystem-auth'

function isUserFileAccess(
  access: unknown
): access is Extract<LocalFileAccess, { kind: 'user-file' }> {
  return (
    !!access && typeof access === 'object' && (access as { kind?: unknown }).kind === 'user-file'
  )
}

/**
 * A file the person named by a gesture (picked, dropped, typed) may lie outside every project, as
 * in upstream's user-file access: an absolute path, never a device, and a network share only on a
 * host this session approved (a drop approves its own).
 */
function resolveUserNamedLocalPath(targetPath: string): string {
  if (typeof targetPath !== 'string' || !isAbsolute(targetPath)) {
    throw new Error(PATH_ACCESS_DENIED_MESSAGE)
  }
  const resolvedTarget = resolve(targetPath)
  for (const path of [targetPath, resolvedTarget]) {
    if (isDeviceNamespacePath(path) || isWindowsReservedDeviceName(path)) {
      throw new Error(PATH_ACCESS_DENIED_MESSAGE)
    }
  }
  if (isNetworkSharePath(resolvedTarget)) {
    const host = extractUncShareHost(resolvedTarget)
    if (!host || !isApprovedUncHost(host)) {
      throw new Error(PATH_ACCESS_DENIED_MESSAGE)
    }
  }
  return resolvedTarget
}

/** Project paths keep the ordinary check; user-file access adds a user-named file outside them. */
export async function resolveReadPathForAccess(
  targetPath: string,
  access: unknown,
  store: Store
): Promise<string> {
  try {
    return await resolveAuthorizedPath(targetPath, store)
  } catch (error) {
    if (!isUserFileAccess(access)) {
      throw error
    }
    return resolveUserNamedLocalPath(targetPath)
  }
}
