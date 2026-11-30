import { afterEach, beforeEach } from 'vitest'

const HOST_PLATFORM = process.platform

function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', { value: platform, configurable: true })
}

// Why (ORCA-1505): a suite whose safeStorage mock has only the sync API covers the sync fallback
// Linux and Windows take; macOS never takes it (secret-store-keychain-wait.test.ts covers macOS),
// so a Mac host runs the suite as Linux instead of failing on the darwin branch.
export function runSecretStoreSuiteOnSyncFallbackPlatform(): void {
  beforeEach(() => {
    if (HOST_PLATFORM === 'darwin') {
      setPlatform('linux')
    }
  })
  afterEach(() => {
    setPlatform(HOST_PLATFORM)
  })
}
