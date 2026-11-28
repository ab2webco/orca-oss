import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { safeStorage } from 'electron'
import { writeSecureJsonFile } from '../../shared/secure-file'
import { CredentialKeychainWaitError } from '../integration-credential-file'
import { PendingCredentialReads } from '../integration-credential-pending-reads'
import { decryptSecretOffMainThread } from '../safe-storage-async-decrypt'
import { encryptSecretOffMainThread, LatestSecretWrites } from '../safe-storage-async-encrypt'
import type {
  OrcaCloudCapabilities,
  OrcaCloudOrgSummary,
  OrcaCloudSessionPersistence
} from '../../shared/orca-profiles'
import { getOrcaProfileDirectory } from './profile-storage-paths'
import { allowsPlaintextOrcaCloudSession } from './profile-cloud-auth-config'
import type { OrcaCloudSessionExchangeResponse } from './profile-cloud-session-exchange'
import {
  cloudSessionIdentity,
  isCloudSessionMutationCurrent,
  recordSuccessfulCloudSessionLogin,
  type CloudSessionMutationSnapshot
} from './profile-cloud-session-mutation'

export type OrcaCloudSession = {
  accessToken: string
  refreshToken: string
  expiresAt: number
  capabilities: OrcaCloudCapabilities
  organizations?: OrcaCloudOrgSummary[]
}

export type OrcaCloudSessionReadResult =
  | { status: 'found'; session: OrcaCloudSession; persistence: OrcaCloudSessionPersistence }
  | { status: 'missing'; persistence: 'none' }
  | { status: 'decrypt-failed'; persistence: 'none'; error: string }

type PersistedEncryptedSession = {
  version: 1
  format: 'electron-safe-storage-v1'
  savedAt: number
  ciphertext: string
}

type PersistedPlaintextSession = {
  version: 1
  format: 'dev-plaintext-v1'
  savedAt: number
  session: OrcaCloudSession
}

type CachedOrcaCloudSession = {
  session: OrcaCloudSession
  persistence: Exclude<OrcaCloudSessionPersistence, 'none'>
}

const memorySessions = new Map<string, CachedOrcaCloudSession>()
const pendingSessions = new Map<string, CachedOrcaCloudSession & { isCurrent: () => boolean }>()
const saveQueues = new Map<string, Promise<unknown>>()
const latestWrites = new LatestSecretWrites()
const pendingReads = new PendingCredentialReads<OrcaCloudSessionReadResult>('Orca Lab account')

function sessionCacheKey(profileId: string, userDataPath: string): string {
  return `${userDataPath}\0${profileId}`
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isOrcaCloudSession(value: unknown): value is OrcaCloudSession {
  if (!isObject(value) || !isObject(value.capabilities) || !isObject(value.capabilities.flags)) {
    return false
  }
  if (value.organizations !== undefined && !isOrcaCloudOrganizations(value.organizations)) {
    return false
  }
  return (
    typeof value.accessToken === 'string' &&
    value.accessToken.length > 0 &&
    typeof value.refreshToken === 'string' &&
    value.refreshToken.length > 0 &&
    typeof value.expiresAt === 'number' &&
    Number.isFinite(value.expiresAt) &&
    typeof value.capabilities.refreshedAt === 'number' &&
    Number.isFinite(value.capabilities.refreshedAt)
  )
}

function isOrcaCloudOrganizations(value: unknown): value is OrcaCloudOrgSummary[] {
  if (!Array.isArray(value)) {
    return false
  }
  return value.every((organization) => {
    if (!isObject(organization)) {
      return false
    }
    return (
      typeof organization.orgId === 'string' &&
      organization.orgId.length > 0 &&
      typeof organization.name === 'string' &&
      organization.name.length > 0 &&
      (organization.role === undefined || typeof organization.role === 'string')
    )
  })
}

export function getOrcaCloudSessionPath(profileId: string, userDataPath: string): string {
  return join(getOrcaProfileDirectory(profileId, userDataPath), 'account-session.json.enc')
}

export async function saveOrcaCloudSession(
  profileId: string,
  userDataPath: string,
  session: OrcaCloudSession,
  isCurrent: () => boolean = () => true
): Promise<OrcaCloudSessionPersistence | null> {
  const cacheKey = sessionCacheKey(profileId, userDataPath)
  const isLatest = latestWrites.capture(cacheKey)
  // Why: a reader that merges and saves during this encrypt must build on this session and land
  // after it, or a rotated refresh token is rolled back. Saves run in order; a clear cancels them.
  const pending = {
    session,
    persistence: memorySessions.get(cacheKey)?.persistence ?? ('memory-only' as const),
    isCurrent: () => isLatest() && isCurrent()
  }
  pendingSessions.set(cacheKey, pending)
  pendingReads.forget(cacheKey)
  const encrypting = (saveQueues.get(cacheKey) ?? Promise.resolve())
    .catch(() => null)
    .then(() => encryptSecretOffMainThread(JSON.stringify(session)))
  saveQueues.set(cacheKey, encrypting)
  let encrypted: Buffer | null
  try {
    encrypted = await encrypting
  } finally {
    if (pendingSessions.get(cacheKey) === pending) {
      pendingSessions.delete(cacheKey)
    }
  }
  // Why: checked in the write's own turn, so a refresh captured before sign-out/org-switch
  // or a save superseded during the encrypt cannot resurrect the session.
  if (!pending.isCurrent()) {
    return null
  }
  if (encrypted) {
    const persisted: PersistedEncryptedSession = {
      version: 1,
      format: 'electron-safe-storage-v1',
      savedAt: Date.now(),
      ciphertext: encrypted.toString('base64')
    }
    writeSecureJsonFile(getOrcaCloudSessionPath(profileId, userDataPath), persisted)
    memorySessions.set(cacheKey, { session, persistence: 'encrypted' })
    return 'encrypted'
  }
  if (allowsPlaintextOrcaCloudSession()) {
    const plaintext: PersistedPlaintextSession = {
      version: 1,
      format: 'dev-plaintext-v1',
      savedAt: Date.now(),
      session
    }
    writeSecureJsonFile(getOrcaCloudSessionPath(profileId, userDataPath), plaintext)
    memorySessions.set(cacheKey, { session, persistence: 'dev-plaintext' })
    return 'dev-plaintext'
  }

  // Why: Orca account refresh tokens must not silently fall back to plaintext
  // in production. Memory-only keeps cloud features usable until restart.
  memorySessions.set(cacheKey, { session, persistence: 'memory-only' })
  return 'memory-only'
}

export function saveOrcaCloudSessionExchange(
  profileId: string,
  userDataPath: string,
  exchange: OrcaCloudSessionExchangeResponse
): Promise<OrcaCloudSessionPersistence | null> {
  recordSuccessfulCloudSessionLogin(cloudSessionIdentity(profileId, exchange.cloud), userDataPath)
  return saveOrcaCloudSession(profileId, userDataPath, {
    accessToken: exchange.accessToken,
    refreshToken: exchange.refreshToken,
    expiresAt: exchange.expiresAt,
    organizations: exchange.organizations,
    capabilities: exchange.capabilities
  })
}

export function saveOrcaCloudSessionIfCurrent(
  profileId: string,
  userDataPath: string,
  session: OrcaCloudSession,
  snapshot: CloudSessionMutationSnapshot
): Promise<OrcaCloudSessionPersistence | null> {
  return saveOrcaCloudSession(profileId, userDataPath, session, () =>
    isCloudSessionMutationCurrent(profileId, userDataPath, snapshot)
  )
}

const OS_ENCRYPTION_UNAVAILABLE = 'OS-backed encryption is unavailable.'
const UNDECRYPTABLE_SESSION = 'Could not decrypt saved Orca Lab account session.'

function decryptFailed(error: string): OrcaCloudSessionReadResult {
  return { status: 'decrypt-failed', persistence: 'none', error }
}

function currentSession(cacheKey: string): OrcaCloudSessionReadResult | null {
  const pending = pendingSessions.get(cacheKey)
  const memorySession = pending?.isCurrent() ? pending : memorySessions.get(cacheKey)
  return memorySession
    ? { status: 'found', session: memorySession.session, persistence: memorySession.persistence }
    : null
}

function parseDecryptedSession(decrypted: string): OrcaCloudSessionReadResult {
  const session = JSON.parse(decrypted) as OrcaCloudSession
  if (!isOrcaCloudSession(session)) {
    return decryptFailed('Invalid saved session.')
  }
  return { status: 'found', session, persistence: 'encrypted' }
}

function decryptSessionSync(ciphertext: Buffer): OrcaCloudSessionReadResult {
  if (!safeStorage.isEncryptionAvailable()) {
    return decryptFailed(OS_ENCRYPTION_UNAVAILABLE)
  }
  return parseDecryptedSession(safeStorage.decryptString(ciphertext))
}

async function loadOrcaCloudSession(path: string): Promise<OrcaCloudSessionReadResult> {
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf-8')) as
      | PersistedEncryptedSession
      | PersistedPlaintextSession
    if (parsed.version !== 1) {
      return decryptFailed('Unsupported session format.')
    }
    if (parsed.format === 'electron-safe-storage-v1') {
      const ciphertext = Buffer.from(parsed.ciphertext, 'base64')
      const decrypted = await decryptSecretOffMainThread(ciphertext, {
        darwin: (failure) =>
          decryptFailed(
            failure === 'unavailable' ? OS_ENCRYPTION_UNAVAILABLE : UNDECRYPTABLE_SESSION
          ),
        sync: () => decryptSessionSync(ciphertext)
      })
      return typeof decrypted === 'string' ? parseDecryptedSession(decrypted) : decrypted
    }
    if (parsed.format === 'dev-plaintext-v1' && allowsPlaintextOrcaCloudSession()) {
      if (!isOrcaCloudSession(parsed.session)) {
        return decryptFailed('Invalid saved session.')
      }
      return { status: 'found', session: parsed.session, persistence: 'dev-plaintext' }
    }
    return decryptFailed('Unsafe session format.')
  } catch {
    return decryptFailed(UNDECRYPTABLE_SESSION)
  }
}

export async function readOrcaCloudSession(
  profileId: string,
  userDataPath: string
): Promise<OrcaCloudSessionReadResult> {
  const cacheKey = sessionCacheKey(profileId, userDataPath)
  const current = currentSession(cacheKey)
  if (current) {
    return current
  }
  const path = getOrcaCloudSessionPath(profileId, userDataPath)
  if (!existsSync(path)) {
    return { status: 'missing', persistence: 'none' }
  }
  try {
    const read = await pendingReads.read(cacheKey, {
      load: () => loadOrcaCloudSession(path),
      commit: (result) => {
        if (result?.status === 'found' && result.persistence !== 'none') {
          memorySessions.set(cacheKey, { session: result.session, persistence: result.persistence })
        }
      },
      fail: () => decryptFailed(UNDECRYPTABLE_SESSION),
      // Why: a save or sign-out during the read owns the session now.
      latest: () => currentSession(cacheKey) ?? { status: 'missing', persistence: 'none' }
    })
    return read ?? { status: 'missing', persistence: 'none' }
  } catch (error) {
    if (error instanceof CredentialKeychainWaitError) {
      return decryptFailed(error.message)
    }
    throw error
  }
}

export function clearOrcaCloudSession(profileId: string, userDataPath: string): void {
  latestWrites.supersede(sessionCacheKey(profileId, userDataPath))
  pendingReads.forget(sessionCacheKey(profileId, userDataPath))
  memorySessions.delete(sessionCacheKey(profileId, userDataPath))
  rmSync(getOrcaCloudSessionPath(profileId, userDataPath), { force: true })
}
