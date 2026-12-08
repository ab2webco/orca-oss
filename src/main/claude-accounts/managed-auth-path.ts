import { existsSync, lstatSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { app } from 'electron'
import { writeFileAtomically } from '../codex-accounts/fs-utils'

const MANAGED_AUTH_MARKER = '.orca-managed-claude-auth'

export function getClaudeManagedAccountsRoot(): string {
  return join(app.getPath('userData'), 'claude-accounts')
}

/** The same root, or null where Electron has no userData path to give (a host probe never throws). */
export function claudeManagedAccountsRootOrNull(): string | null {
  try {
    return getClaudeManagedAccountsRoot()
  } catch {
    return null
  }
}

export function getOrcaProfilePaths(): { profilesRoot: string; currentProfilePath: string } {
  const currentProfilePath = app.getPath('userData')
  return { profilesRoot: dirname(currentProfilePath), currentProfilePath }
}

export function resolveOwnedClaudeManagedAuthPath(
  accountId: string,
  candidatePath: string,
  options: { adoptLegacyMarker?: boolean } = {}
): string | null {
  const rootPath = getClaudeManagedAccountsRoot()
  const resolvedCandidate = resolve(candidatePath)
  if (!existsSync(resolvedCandidate) || !existsSync(rootPath)) {
    return null
  }
  try {
    if (lstatSync(resolvedCandidate).isSymbolicLink()) {
      return null
    }
    const canonicalCandidate = realpathSync(resolvedCandidate)
    const canonicalRoot = realpathSync(rootPath)
    if (
      canonicalCandidate === canonicalRoot ||
      !canonicalCandidate.startsWith(canonicalRoot + sep)
    ) {
      return null
    }
    const relativePath = relative(canonicalRoot, canonicalCandidate)
    const relativeParts = relativePath.split(sep)
    const escaped = relativePath.startsWith('..') || relativePath.includes(`..${sep}`)
    if (
      escaped ||
      relativeParts.length !== 2 ||
      relativeParts[0] !== accountId ||
      relativeParts[1] !== 'auth'
    ) {
      return null
    }
    const markerPath = join(canonicalCandidate, MANAGED_AUTH_MARKER)
    const markerValid = isManagedAuthMarkerValid(markerPath, accountId)
    if (!markerValid && options.adoptLegacyMarker) {
      writeFileSync(markerPath, `${accountId}\n`, { encoding: 'utf-8', mode: 0o600, flag: 'wx' })
    }
    if (!markerValid && !isManagedAuthMarkerValid(markerPath, accountId)) {
      return null
    }
    return canonicalCandidate
  } catch {
    return null
  }
}

export type ManagedAuthFileName =
  | '.credentials.json'
  | 'oauth-account.json'
  | 'settings.json'
  | '.claude.json'

export function readClaudeManagedAuthFile(
  managedAuthPath: string,
  filename: ManagedAuthFileName
): string | null {
  const filePath = resolve(managedAuthPath, filename)
  try {
    if (!isOwnedChildFile(managedAuthPath, filePath)) {
      return null
    }
    return readFileSync(filePath, 'utf-8')
  } catch {
    return null
  }
}

export type ClaudeManagedAuthFileProbe =
  | { state: 'missing' }
  | { state: 'read'; contents: string }
  | { state: 'unreadable' }

// Why not readClaudeManagedAuthFile: its null cannot tell a missing file from a
// read that failed for a moment (EBUSY, EACCES, EIO), and only the first is final.
export function probeClaudeManagedAuthFile(
  managedAuthPath: string,
  filename: ManagedAuthFileName
): ClaudeManagedAuthFileProbe {
  const filePath = resolve(managedAuthPath, filename)
  try {
    lstatSync(filePath)
    if (!isOwnedChildFile(managedAuthPath, filePath)) {
      return { state: 'missing' }
    }
    return { state: 'read', contents: readFileSync(filePath, 'utf-8') }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException | null)?.code
    return code === 'ENOENT' || code === 'ENOTDIR' ? { state: 'missing' } : { state: 'unreadable' }
  }
}

export function writeClaudeManagedAuthFile(
  managedAuthPath: string,
  filename: ManagedAuthFileName,
  contents: string
): void {
  const filePath = resolve(managedAuthPath, filename)
  if (existsSync(filePath) && !isOwnedChildFile(managedAuthPath, filePath)) {
    throw new Error('Managed Claude auth child file is not owned by Orca Lab.')
  }
  writeFileAtomically(filePath, contents, { mode: 0o600 })
}

function isManagedAuthMarkerValid(markerPath: string, accountId: string): boolean {
  try {
    if (
      !existsSync(markerPath) ||
      lstatSync(markerPath).isSymbolicLink() ||
      !lstatSync(markerPath).isFile()
    ) {
      return false
    }
    return readFileSync(markerPath, 'utf-8').trim() === accountId
  } catch {
    return false
  }
}

function isOwnedChildFile(managedAuthPath: string, filePath: string): boolean {
  if (
    !existsSync(filePath) ||
    lstatSync(filePath).isSymbolicLink() ||
    !lstatSync(filePath).isFile()
  ) {
    return false
  }
  const canonicalAuthPath = realpathSync(managedAuthPath)
  const canonicalFilePath = realpathSync(filePath)
  return canonicalFilePath.startsWith(canonicalAuthPath + sep)
}
