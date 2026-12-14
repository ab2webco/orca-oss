import { realpath } from 'node:fs/promises'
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
import { isChatImageTarget } from './filesystem/access/chat-image-target'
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

export function isChatImageAccess(access: unknown): boolean {
  return (
    !!access && typeof access === 'object' && (access as { kind?: unknown }).kind === 'chat-image'
  )
}

/**
 * Upstream's chat-image access: an image a chat shows, wherever it lies on this machine, judged by
 * its real target, so a `.png` link to a secret is refused; never a device, and never a share
 * outside a project.
 */
async function resolveChatImageLocalPath(targetPath: string, store: Store): Promise<string> {
  if (typeof targetPath !== 'string' || !isAbsolute(targetPath)) {
    throw new Error(PATH_ACCESS_DENIED_MESSAGE)
  }
  const resolvedTarget = resolve(targetPath)
  const refused = (path: string): boolean =>
    isDeviceNamespacePath(path) || isWindowsReservedDeviceName(path)
  if (refused(resolvedTarget) || isNetworkSharePath(resolvedTarget)) {
    throw new Error(PATH_ACCESS_DENIED_MESSAGE)
  }
  const realTarget = resolve(await realpath(resolvedTarget))
  if (refused(realTarget)) {
    throw new Error(PATH_ACCESS_DENIED_MESSAGE)
  }
  if (isNetworkSharePath(realTarget)) {
    // A local link can lead onto a share; only a project root authorizes that.
    await resolveAuthorizedPath(realTarget, store)
  }
  if (!(await isChatImageTarget(realTarget))) {
    throw new Error(PATH_ACCESS_DENIED_MESSAGE)
  }
  return realTarget
}

/** Project paths keep the ordinary check; user-file and chat-image access add files outside them. */
export async function resolveReadPathForAccess(
  targetPath: string,
  access: unknown,
  store: Store
): Promise<string> {
  try {
    return await resolveAuthorizedPath(targetPath, store)
  } catch (error) {
    if (isChatImageAccess(access)) {
      // A missing file must read the same as a refused one, or the answer leaks what exists.
      return resolveChatImageLocalPath(targetPath, store).catch(() => {
        throw new Error(PATH_ACCESS_DENIED_MESSAGE)
      })
    }
    if (!isUserFileAccess(access)) {
      throw error
    }
    return resolveUserNamedLocalPath(targetPath)
  }
}
