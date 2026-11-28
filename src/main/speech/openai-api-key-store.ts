import { safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { PendingCredentialReads } from '../integration-credential-pending-reads'
import { decryptSecretOffMainThread } from '../safe-storage-async-decrypt'
import { encryptSecretOffMainThread, LatestSecretWrites } from '../safe-storage-async-encrypt'

type StoredOpenAiKey = {
  encryptedKeyBase64: string
}

const OPENAI_SPEECH_TOKEN_FILE = 'openai-speech-token.enc'
let cachedOpenAiSpeechApiKey: string | null = null
const latestWrites = new LatestSecretWrites()
const pendingReads = new PendingCredentialReads<string>('OpenAI speech')

function getOrcaDir(): string {
  return join(homedir(), '.orca')
}

function ensureOrcaDir(): void {
  const dir = getOrcaDir()
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true })
  }
}

function getOpenAiKeyPath(): string {
  return join(getOrcaDir(), OPENAI_SPEECH_TOKEN_FILE)
}

function readLegacyJsonStoredOpenAiKey(): StoredOpenAiKey | null {
  const keyPath = getOpenAiKeyPath()
  if (!existsSync(keyPath)) {
    return null
  }
  try {
    const parsed = JSON.parse(readFileSync(keyPath, 'utf8')) as Partial<StoredOpenAiKey>
    if (typeof parsed.encryptedKeyBase64 !== 'string' || parsed.encryptedKeyBase64 === '') {
      return null
    }
    return { encryptedKeyBase64: parsed.encryptedKeyBase64 }
  } catch {
    return null
  }
}

export function hasOpenAiSpeechApiKey(): boolean {
  // Why: Settings and model-state refresh call this on startup; checking file
  // existence avoids decrypting safeStorage and triggering macOS keychain prompts.
  return existsSync(getOpenAiKeyPath())
}

export async function saveOpenAiSpeechApiKey(apiKey: string): Promise<void> {
  const trimmed = apiKey.trim()
  if (!trimmed) {
    throw new Error('OpenAI API key is required')
  }
  const isLatest = latestWrites.begin(OPENAI_SPEECH_TOKEN_FILE)
  const encrypted = await encryptSecretOffMainThread(trimmed)
  if (!isLatest()) {
    return
  }
  ensureOrcaDir()
  pendingReads.forget(OPENAI_SPEECH_TOKEN_FILE)
  if (encrypted) {
    writeFileSync(getOpenAiKeyPath(), encrypted, { mode: 0o600 })
  } else {
    console.warn(
      '[speech] safeStorage encryption unavailable — storing OpenAI speech key in plaintext'
    )
    writeFileSync(getOpenAiKeyPath(), trimmed, { encoding: 'utf8', mode: 0o600 })
  }
  cachedOpenAiSpeechApiKey = trimmed
}

function throwUndecryptable(): never {
  throw new Error('OpenAI API key could not be decrypted')
}

async function decryptStoredOpenAiKey(): Promise<string> {
  const raw = readFileSync(getOpenAiKeyPath())
  const legacyJson = readLegacyJsonStoredOpenAiKey()
  if (legacyJson) {
    const ciphertext = Buffer.from(legacyJson.encryptedKeyBase64, 'base64')
    return decryptSecretOffMainThread(ciphertext, {
      darwin: throwUndecryptable,
      sync: () => safeStorage.decryptString(ciphertext)
    })
  }
  return decryptSecretOffMainThread(raw, {
    darwin: throwUndecryptable,
    sync: () =>
      safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString('utf8')
  })
}

export async function readOpenAiSpeechApiKey(): Promise<string> {
  if (cachedOpenAiSpeechApiKey !== null) {
    return cachedOpenAiSpeechApiKey
  }
  if (!existsSync(getOpenAiKeyPath())) {
    throw new Error('OpenAI API key is not configured')
  }
  const apiKey = await pendingReads.read(OPENAI_SPEECH_TOKEN_FILE, {
    load: decryptStoredOpenAiKey,
    commit: (key) => {
      cachedOpenAiSpeechApiKey = key
    },
    fail: throwUndecryptable,
    latest: () => cachedOpenAiSpeechApiKey
  })
  if (apiKey === null) {
    throw new Error('OpenAI API key is not configured')
  }
  return apiKey
}

export function clearOpenAiSpeechApiKey(): void {
  latestWrites.supersede(OPENAI_SPEECH_TOKEN_FILE)
  pendingReads.forget(OPENAI_SPEECH_TOKEN_FILE)
  cachedOpenAiSpeechApiKey = null
  rmSync(getOpenAiKeyPath(), { force: true })
}
