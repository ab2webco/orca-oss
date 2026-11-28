import { safeStorage } from 'electron'
import { existsSync, readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { hardenExistingSecureFile, writeSecureFile } from '../../shared/secure-file'
import { PendingCredentialReads } from '../integration-credential-pending-reads'
import { decryptSecretOffMainThread } from '../safe-storage-async-decrypt'
import { encryptSecretOffMainThread, LatestSecretWrites } from '../safe-storage-async-encrypt'

const MINIMAX_COOKIE_FILE = 'minimax-session-cookie.enc'
const COOKIE_ENVELOPE_PREFIX = 'orca-minimax-cookie:v1:'
let cachedMiniMaxCookie: string | null = null
let warnedMiniMaxCookieStatusHardenFailure = false
const latestWrites = new LatestSecretWrites()
const pendingReads = new PendingCredentialReads<string>('MiniMax')

type MiniMaxCookieEnvelope = {
  kind: 'encrypted' | 'plaintext'
  payload: Buffer
}

function getOrcaDir(): string {
  return join(homedir(), '.orca')
}

function getMiniMaxCookiePath(): string {
  return join(getOrcaDir(), MINIMAX_COOKIE_FILE)
}

function encodeCookieEnvelope(kind: MiniMaxCookieEnvelope['kind'], payload: Buffer): string {
  return `${COOKIE_ENVELOPE_PREFIX}${kind}:${payload.toString('base64')}`
}

function decodeCookieEnvelope(raw: Buffer): MiniMaxCookieEnvelope | null {
  const text = raw.toString('utf8')
  if (!text.startsWith(COOKIE_ENVELOPE_PREFIX)) {
    return null
  }
  const rest = text.slice(COOKIE_ENVELOPE_PREFIX.length)
  const separator = rest.indexOf(':')
  if (separator === -1) {
    throw new Error('MiniMax session cookie could not be decrypted')
  }
  const kind = rest.slice(0, separator)
  if (kind !== 'encrypted' && kind !== 'plaintext') {
    throw new Error('MiniMax session cookie could not be decrypted')
  }
  return {
    kind,
    payload: Buffer.from(rest.slice(separator + 1), 'base64')
  }
}

// Why: migrates cookies saved before the envelope format existed. Older files
// hold raw bytes (safeStorage-encrypted or plaintext), so we sniff the content
// to tell the two apart rather than removing this as seemingly dead code.
function looksLikeCookieHeader(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) {
    return false
  }
  for (let index = 0; index < trimmed.length; index += 1) {
    const code = trimmed.charCodeAt(index)
    if (code < 32 || code === 127) {
      return false
    }
  }
  return (
    /^Cookie:\s*\S+/i.test(trimmed) ||
    /(?:^|;\s*)[A-Za-z0-9_.-]+\s*=/.test(trimmed) ||
    /(?:^|[;\s])[A-Za-z0-9_.-]+\s*:\s*["'][^"']+["']/.test(trimmed)
  )
}

function readEnvelope(envelope: MiniMaxCookieEnvelope): string {
  if (envelope.kind === 'plaintext') {
    return envelope.payload.toString('utf8')
  }
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('MiniMax session cookie could not be decrypted')
  }
  return safeStorage.decryptString(envelope.payload)
}

function readLegacyCookie(raw: Buffer): string {
  if (safeStorage.isEncryptionAvailable()) {
    try {
      return safeStorage.decryptString(raw)
    } catch {
      return readLegacyPlaintextCookie(raw)
    }
  }
  return readLegacyPlaintextCookie(raw)
}

function readLegacyPlaintextCookie(raw: Buffer): string {
  const plaintext = raw.toString('utf8')
  if (looksLikeCookieHeader(plaintext)) {
    return plaintext
  }
  return throwUndecryptable()
}

function throwUndecryptable(): never {
  throw new Error('MiniMax session cookie could not be decrypted')
}

async function decryptStoredCookie(raw: Buffer): Promise<string> {
  const envelope = decodeCookieEnvelope(raw)
  if (envelope?.kind === 'plaintext') {
    return envelope.payload.toString('utf8')
  }
  if (envelope) {
    return decryptSecretOffMainThread(envelope.payload, {
      darwin: throwUndecryptable,
      sync: () => readEnvelope(envelope)
    })
  }
  return decryptSecretOffMainThread(raw, {
    darwin: () => readLegacyPlaintextCookie(raw),
    sync: () => readLegacyCookie(raw)
  })
}

export function hasMiniMaxSessionCookie(): boolean {
  const keyPath = getMiniMaxCookiePath()
  if (!existsSync(keyPath)) {
    return false
  }
  try {
    hardenExistingSecureFile(keyPath)
  } catch (error) {
    if (!warnedMiniMaxCookieStatusHardenFailure) {
      warnedMiniMaxCookieStatusHardenFailure = true
      console.warn('[minimax] Failed to harden MiniMax cookie file while checking status', error)
    }
  }
  return true
}

export async function saveMiniMaxSessionCookie(cookie: string): Promise<void> {
  const trimmed = cookie.trim()
  if (!trimmed) {
    throw new Error('MiniMax session cookie is required')
  }
  const isLatest = latestWrites.begin(MINIMAX_COOKIE_FILE)
  const encrypted = await encryptSecretOffMainThread(trimmed)
  if (!isLatest()) {
    return
  }
  if (!encrypted) {
    console.warn(
      '[minimax] safeStorage encryption unavailable — storing MiniMax cookie in plaintext'
    )
  }
  pendingReads.forget(MINIMAX_COOKIE_FILE)
  writeSecureFile(
    getMiniMaxCookiePath(),
    encrypted
      ? encodeCookieEnvelope('encrypted', encrypted)
      : encodeCookieEnvelope('plaintext', Buffer.from(trimmed, 'utf8'))
  )
  cachedMiniMaxCookie = trimmed
}

export async function readMiniMaxSessionCookie(): Promise<string | null> {
  if (cachedMiniMaxCookie !== null) {
    return cachedMiniMaxCookie
  }
  const keyPath = getMiniMaxCookiePath()
  if (!existsSync(keyPath)) {
    return null
  }
  // Why: keep hardening out of the decode/decrypt try below so a chmod/ACL
  // failure isn't misreported as a decrypt failure (matches hasMiniMaxSessionCookie).
  try {
    hardenExistingSecureFile(keyPath)
  } catch (error) {
    console.warn('[minimax] Failed to harden MiniMax cookie file while reading', error)
  }
  return pendingReads.read(MINIMAX_COOKIE_FILE, {
    load: async () => decryptStoredCookie(readFileSync(keyPath)),
    commit: (cookie) => {
      cachedMiniMaxCookie = cookie
    },
    fail: (error) => {
      console.error('[minimax] failed to decode/decrypt session cookie', error)
      throw new Error('MiniMax session cookie could not be decrypted')
    },
    latest: () => cachedMiniMaxCookie
  })
}

export function clearMiniMaxSessionCookie(): void {
  latestWrites.supersede(MINIMAX_COOKIE_FILE)
  pendingReads.forget(MINIMAX_COOKIE_FILE)
  cachedMiniMaxCookie = null
  rmSync(getMiniMaxCookiePath(), { force: true })
}
