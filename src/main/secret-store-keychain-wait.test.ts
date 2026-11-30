import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import type * as Os from 'node:os'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { safeStorageMock } = vi.hoisted(() => ({
  safeStorageMock: {
    isEncryptionAvailable: vi.fn(),
    encryptString: vi.fn(),
    decryptString: vi.fn(),
    isAsyncEncryptionAvailable: vi.fn(),
    decryptStringAsync: vi.fn()
  }
}))

const KEYCHAIN_WAIT_MS = 10_000
const CIPHERTEXT = Buffer.from([0x76, 0x31, 0x30, 0x01, 0x02, 0x41])
const CLOUD_SESSION = {
  accessToken: 'access-a',
  refreshToken: 'refresh-a',
  expiresAt: 1,
  capabilities: { flags: {}, refreshedAt: 1 }
}

let tempHome = ''

type Outcome = { value: unknown } | { error: string }

type StoreCase = {
  store: string
  plaintext: string
  write: () => void
  // Loads the store and returns a read that reports the store's own result shape as an Outcome.
  load: () => Promise<() => Promise<Outcome>>
  expected: unknown
  decryptFailure: string
  unavailableFailure: string
  // Plugin secrets keep no cache, so a later read asks the Keychain again.
  decryptCallsAfterLateAnswer: number
}

function writeFile(path: string, content: Buffer | string): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, content)
}

async function settle(read: () => Promise<unknown>): Promise<Outcome> {
  try {
    return { value: await read() }
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) }
  }
}

const STORES: StoreCase[] = [
  {
    store: 'MiniMax cookie',
    plaintext: '_token=a',
    write: () =>
      writeFile(
        join(tempHome, '.orca', 'minimax-session-cookie.enc'),
        `orca-minimax-cookie:v1:encrypted:${CIPHERTEXT.toString('base64')}`
      ),
    load: async () => {
      const { readMiniMaxSessionCookie } = await import('./minimax/minimax-cookie-store')
      return () => settle(readMiniMaxSessionCookie)
    },
    expected: { value: '_token=a' },
    decryptFailure: 'MiniMax session cookie could not be decrypted',
    unavailableFailure: 'MiniMax session cookie could not be decrypted',
    decryptCallsAfterLateAnswer: 1
  },
  {
    store: 'OpenAI speech key',
    plaintext: 'sk-a',
    write: () => writeFile(join(tempHome, '.orca', 'openai-speech-token.enc'), CIPHERTEXT),
    load: async () => {
      const { readOpenAiSpeechApiKey } = await import('./speech/openai-api-key-store')
      return () => settle(readOpenAiSpeechApiKey)
    },
    expected: { value: 'sk-a' },
    decryptFailure: 'OpenAI API key could not be decrypted',
    unavailableFailure: 'OpenAI API key could not be decrypted',
    decryptCallsAfterLateAnswer: 1
  },
  {
    store: 'Orca Lab account session',
    plaintext: JSON.stringify(CLOUD_SESSION),
    write: () =>
      writeFile(
        join(tempHome, 'profiles', 'p', 'account-session.json.enc'),
        JSON.stringify({
          version: 1,
          format: 'electron-safe-storage-v1',
          savedAt: 1,
          ciphertext: CIPHERTEXT.toString('base64')
        })
      ),
    load: async () => {
      const { readOrcaCloudSession } = await import('./orca-profiles/profile-cloud-session-store')
      return async () => {
        const read = await readOrcaCloudSession('p', tempHome)
        return read.status === 'decrypt-failed' ? { error: read.error } : { value: read }
      }
    },
    expected: { value: { status: 'found', session: CLOUD_SESSION, persistence: 'encrypted' } },
    decryptFailure: 'Could not decrypt saved Orca Lab account session.',
    unavailableFailure: 'OS-backed encryption is unavailable.',
    decryptCallsAfterLateAnswer: 1
  },
  {
    store: 'plugin secret',
    plaintext: 'plugin-token',
    write: () =>
      writeFile(
        join(tempHome, 'plugins', 'acme.demo', 'secrets.json.enc'),
        JSON.stringify({
          version: 1,
          format: 'electron-safe-storage-v1',
          ciphertexts: { token: CIPHERTEXT.toString('base64') }
        })
      ),
    load: async () => {
      const { PluginSecretsStore } = await import('./plugins/plugin-secrets-store')
      return async () => {
        const read = await new PluginSecretsStore(join(tempHome, 'plugins'), 'acme.demo').get(
          'token'
        )
        return read.ok ? { value: read.value } : { error: read.error }
      }
    },
    expected: { value: 'plugin-token' },
    decryptFailure: 'failed to decrypt stored secret',
    unavailableFailure: 'OS-backed encryption is unavailable',
    decryptCallsAfterLateAnswer: 2
  }
]

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => {
    resolve = res
  })
  return { promise, resolve }
}

function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true })
}

const ORIGINAL_PLATFORM = process.platform

beforeEach(() => {
  vi.resetModules()
  tempHome = mkdtempSync(join(tmpdir(), 'orca-secret-store-'))
  vi.doMock('electron', () => ({
    safeStorage: safeStorageMock,
    app: { isPackaged: true, getPath: () => tempHome }
  }))
  for (const specifier of ['os', 'node:os']) {
    vi.doMock(specifier, async () => {
      const actual = await vi.importActual<typeof Os>('node:os')
      return { ...actual, homedir: () => tempHome }
    })
  }
  for (const fn of Object.values(safeStorageMock)) {
    fn.mockReset()
  }
  // Why: on macOS both sync calls read the Keychain on the main thread, which is the freeze under test.
  safeStorageMock.isEncryptionAvailable.mockImplementation(() => {
    throw new Error('sync Keychain read on the main thread')
  })
  safeStorageMock.decryptString.mockImplementation(() => {
    throw new Error('sync Keychain read on the main thread')
  })
  safeStorageMock.isAsyncEncryptionAvailable.mockResolvedValue(true)
  setPlatform('darwin')
})

afterEach(() => {
  setPlatform(ORIGINAL_PLATFORM)
  vi.useRealTimers()
})

describe.each(STORES)('$store read on macOS', (store) => {
  it('decrypts with the async API and never touches the sync Keychain calls', async () => {
    const read = await store.load()
    store.write()
    safeStorageMock.decryptStringAsync.mockResolvedValue({
      result: store.plaintext,
      shouldReEncrypt: false
    })

    await expect(read()).resolves.toEqual(store.expected)
    expect(safeStorageMock.decryptStringAsync).toHaveBeenCalledWith(CIPHERTEXT)
    expect(safeStorageMock.decryptString).not.toHaveBeenCalled()
    expect(safeStorageMock.isEncryptionAvailable).not.toHaveBeenCalled()
  })

  it('fails an unanswered Keychain prompt after the bound, sharing one request', async () => {
    const read = await store.load()
    vi.useFakeTimers()
    store.write()
    const prompt = deferred<{ result: string; shouldReEncrypt: boolean }>()
    safeStorageMock.decryptStringAsync.mockReturnValue(prompt.promise)

    const first = read()
    const second = read()
    await vi.advanceTimersByTimeAsync(KEYCHAIN_WAIT_MS)
    const waiting = { error: expect.stringContaining('waiting for Keychain access') }
    await expect(first).resolves.toEqual(waiting)
    await expect(second).resolves.toEqual(waiting)
    expect(safeStorageMock.decryptStringAsync).toHaveBeenCalledTimes(1)

    prompt.resolve({ result: store.plaintext, shouldReEncrypt: false })
    await vi.advanceTimersByTimeAsync(0)
    safeStorageMock.decryptStringAsync.mockResolvedValue({
      result: store.plaintext,
      shouldReEncrypt: false
    })
    await expect(read()).resolves.toEqual(store.expected)
    expect(safeStorageMock.decryptStringAsync).toHaveBeenCalledTimes(
      store.decryptCallsAfterLateAnswer
    )
    expect(safeStorageMock.decryptString).not.toHaveBeenCalled()
    expect(safeStorageMock.isEncryptionAvailable).not.toHaveBeenCalled()
  })

  it('keeps its decrypt error, with no sync fallback, when the async decrypt fails', async () => {
    const read = await store.load()
    store.write()
    safeStorageMock.decryptStringAsync.mockRejectedValue(new Error('denied'))

    await expect(read()).resolves.toEqual({ error: store.decryptFailure })
    expect(safeStorageMock.decryptString).not.toHaveBeenCalled()
    expect(safeStorageMock.isEncryptionAvailable).not.toHaveBeenCalled()
  })

  it('keeps its unavailable error, with no sync fallback, when async encryption is unavailable', async () => {
    const read = await store.load()
    store.write()
    safeStorageMock.isAsyncEncryptionAvailable.mockResolvedValue(false)

    await expect(read()).resolves.toEqual({ error: store.unavailableFailure })
    expect(safeStorageMock.decryptStringAsync).not.toHaveBeenCalled()
    expect(safeStorageMock.decryptString).not.toHaveBeenCalled()
    expect(safeStorageMock.isEncryptionAvailable).not.toHaveBeenCalled()
  })
})
