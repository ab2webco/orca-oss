import { existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { safeStorage } from 'electron'
import { writeSecureFile } from '../../shared/secure-file'
import {
  PLUGIN_STORAGE_KEY_LIMIT,
  PLUGIN_STORAGE_TOTAL_MAX_BYTES
} from '../../shared/plugins/plugin-host-api'
import { pluginDataDir } from './plugin-storage-store'
import {
  boundCredentialKeychainWait,
  CredentialKeychainWaitError
} from '../integration-credential-file'
import { decryptSecretOffMainThread } from '../safe-storage-async-decrypt'
import { encryptSecretOffMainThread, LatestSecretWrites } from '../safe-storage-async-encrypt'

// Shared across instances: each plugin call builds a fresh store for the same vault.
const latestWrites = new LatestSecretWrites()
// Keyed by vault, key and ciphertext, so a read never outlives the value it decrypts.
const pendingGets = new Map<string, Promise<PluginSecretsResult<string | null>>>()

/**
 * Per-plugin secret vault, following the repo's safeStorage-backed
 * credential-file pattern (versioned envelope + base64 ciphertext via the
 * atomic secure-file writer). No plaintext fallback: when OS encryption is
 * unavailable, writes fail loudly instead of silently downgrading — plugin
 * secrets are API-token grade.
 */

type PersistedSecretsFile = {
  version: 1
  format: 'electron-safe-storage-v1'
  /** key → base64 ciphertext of the secret value. */
  ciphertexts: Record<string, string>
}

export type PluginSecretsResult<T> = { ok: true; value: T } | { ok: false; error: string }

export class PluginSecretsStore {
  private readonly filePath: string

  constructor(pluginsDataDir: string, qualifiedKey: string) {
    this.filePath = join(pluginDataDir(pluginsDataDir, qualifiedKey), 'secrets.json.enc')
  }

  private read(): PersistedSecretsFile {
    const empty: PersistedSecretsFile = {
      version: 1,
      format: 'electron-safe-storage-v1',
      ciphertexts: {}
    }
    try {
      if (!existsSync(this.filePath)) {
        return empty
      }
      if (statSync(this.filePath).size > PLUGIN_STORAGE_TOTAL_MAX_BYTES) {
        return empty
      }
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf8')) as PersistedSecretsFile
      if (
        parsed &&
        parsed.version === 1 &&
        parsed.format === 'electron-safe-storage-v1' &&
        parsed.ciphertexts &&
        typeof parsed.ciphertexts === 'object' &&
        !Array.isArray(parsed.ciphertexts)
      ) {
        return parsed
      }
    } catch {
      // Corrupt vaults read as empty; set() rewrites a valid file.
    }
    return empty
  }

  async get(key: string): Promise<PluginSecretsResult<string | null>> {
    const file = this.read()
    const ciphertext = file.ciphertexts[key]
    if (typeof ciphertext !== 'string') {
      return { ok: true, value: null }
    }
    const readKey = `${this.writeKey(key)}\0${ciphertext}`
    let pending = pendingGets.get(readKey)
    if (!pending) {
      pending = decryptPluginSecret(ciphertext).finally(() => pendingGets.delete(readKey))
      pendingGets.set(readKey, pending)
    }
    try {
      return await boundCredentialKeychainWait('plugin', pending)
    } catch (error) {
      if (error instanceof CredentialKeychainWaitError) {
        return { ok: false, error: error.message }
      }
      throw error
    }
  }

  async set(key: string, value: string): Promise<PluginSecretsResult<true>> {
    const isLatest = latestWrites.begin(this.writeKey(key))
    const encrypted = await encryptSecretOffMainThread(value)
    if (!encrypted) {
      return { ok: false, error: 'OS-backed encryption is unavailable; secret not stored' }
    }
    if (!isLatest()) {
      return { ok: true, value: true }
    }
    // Why: read after the await so a concurrent set of another key is not overwritten.
    const file = this.read()
    if (
      !Object.hasOwn(file.ciphertexts, key) &&
      Object.keys(file.ciphertexts).length >= PLUGIN_STORAGE_KEY_LIMIT
    ) {
      return { ok: false, error: `secret vault exceeds the ${PLUGIN_STORAGE_KEY_LIMIT}-key limit` }
    }
    file.ciphertexts[key] = encrypted.toString('base64')
    const nextFile = JSON.stringify(file, null, 2)
    if (Buffer.byteLength(nextFile, 'utf8') > PLUGIN_STORAGE_TOTAL_MAX_BYTES) {
      return { ok: false, error: `secret vault exceeds ${PLUGIN_STORAGE_TOTAL_MAX_BYTES} bytes` }
    }
    writeSecureFile(this.filePath, nextFile)
    return { ok: true, value: true }
  }

  private writeKey(key: string): string {
    return `${this.filePath}\0${key}`
  }

  delete(key: string): void {
    latestWrites.supersede(this.writeKey(key))
    const file = this.read()
    if (Object.hasOwn(file.ciphertexts, key)) {
      delete file.ciphertexts[key]
      writeSecureFile(this.filePath, JSON.stringify(file, null, 2))
    }
  }
}

const ENCRYPTION_UNAVAILABLE = 'OS-backed encryption is unavailable'
const DECRYPT_FAILED = 'failed to decrypt stored secret'

async function decryptPluginSecret(ciphertext: string): Promise<PluginSecretsResult<string>> {
  const raw = Buffer.from(ciphertext, 'base64')
  const decrypted = await decryptSecretOffMainThread<PluginSecretsResult<string>>(raw, {
    darwin: (failure) => ({
      ok: false,
      error: failure === 'unavailable' ? ENCRYPTION_UNAVAILABLE : DECRYPT_FAILED
    }),
    sync: () => decryptPluginSecretSync(raw)
  })
  return typeof decrypted === 'string' ? { ok: true, value: decrypted } : decrypted
}

function decryptPluginSecretSync(raw: Buffer): PluginSecretsResult<string> {
  if (!safeStorage.isEncryptionAvailable()) {
    return { ok: false, error: ENCRYPTION_UNAVAILABLE }
  }
  try {
    return { ok: true, value: safeStorage.decryptString(raw) }
  } catch {
    return { ok: false, error: DECRYPT_FAILED }
  }
}
