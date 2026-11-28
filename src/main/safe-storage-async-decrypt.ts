import { ASYNC_DECRYPT_UNAVAILABLE, decryptOffMainThread } from './integration-credential-file'

export type OffMainThreadDecryptFallbacks<T> = {
  // macOS: the store's result without the sync calls, which read the Keychain on the main thread.
  darwin: (failure: 'unavailable' | 'failed') => T
  // Linux and Windows keep the store's sync reading.
  sync: () => T
}

// Why (ORCA-1390): decryptString and, on macOS, isEncryptionAvailable read the Keychain on the
// main thread, so one unanswered access prompt froze every IPC and CLI call (ORCA-1298).
export async function decryptSecretOffMainThread<T>(
  raw: Buffer,
  fallbacks: OffMainThreadDecryptFallbacks<T>
): Promise<string | T> {
  const decrypted = await decryptOffMainThread(raw)
  if (typeof decrypted === 'string') {
    return decrypted
  }
  if (process.platform !== 'darwin') {
    return fallbacks.sync()
  }
  return fallbacks.darwin(decrypted === ASYNC_DECRYPT_UNAVAILABLE ? 'unavailable' : 'failed')
}
