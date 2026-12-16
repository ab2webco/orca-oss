import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  configureLegacyClaudeKeychainSlotWarning,
  isClaudeLegacyKeychainBlobUnusable,
  noteLegacyClaudeKeychainSlotBlob,
  resetLegacyClaudeKeychainSlotWarningForTests
} from './claude-legacy-keychain-slot-warning'

type FakeWindow = { isDestroyed: () => boolean; isVisible: () => boolean }

const { showMessageBoxMock, windowState, appListeners } = vi.hoisted(() => ({
  showMessageBoxMock: vi.fn(),
  windowState: { focused: null as FakeWindow | null, all: [] as FakeWindow[] },
  appListeners: new Map<string, ((...args: unknown[]) => void)[]>()
}))

vi.mock('electron', () => ({
  app: {
    getLocale: () => 'en',
    once: (event: string, listener: (...args: unknown[]) => void) => {
      appListeners.set(event, [...(appListeners.get(event) ?? []), listener])
    }
  },
  BrowserWindow: {
    getFocusedWindow: () => windowState.focused,
    getAllWindows: () => windowState.all
  },
  dialog: { showMessageBox: showMessageBoxMock }
}))

function fakeWindow(visible = true): FakeWindow {
  return { isDestroyed: () => false, isVisible: () => visible }
}

function emitApp(event: string, ...args: unknown[]): void {
  const listeners = appListeners.get(event) ?? []
  appListeners.delete(event)
  for (const listener of listeners) {
    listener(...args)
  }
}

/** The options object, wherever the call put it (after the parent window). */
function dialogOptions(callIndex = 0): Record<string, unknown> {
  const args = showMessageBoxMock.mock.calls[callIndex] as unknown[]
  return args.at(-1) as Record<string, unknown>
}

const NOW = 1_700_000_000_000

function blob(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    claudeAiOauth: {
      accessToken: 'test-access-value',
      refreshToken: '',
      expiresAt: NOW - 1000,
      ...overrides
    }
  })
}

const originalPlatform = Object.getOwnPropertyDescriptor(process, 'platform')

function setPlatform(platform: NodeJS.Platform): void {
  Object.defineProperty(process, 'platform', {
    configurable: true,
    value: platform
  })
}

describe('isClaudeLegacyKeychainBlobUnusable', () => {
  it('is true for an empty refresh token with an expired access token', () => {
    expect(isClaudeLegacyKeychainBlobUnusable(blob(), NOW)).toBe(true)
  })

  it('is true for a missing refresh token with no access token', () => {
    expect(
      isClaudeLegacyKeychainBlobUnusable(
        blob({ refreshToken: undefined, accessToken: undefined }),
        NOW
      )
    ).toBe(true)
  })

  it('is true for a whitespace refresh token with a blank access token', () => {
    expect(
      isClaudeLegacyKeychainBlobUnusable(blob({ refreshToken: '   ', accessToken: '' }), NOW)
    ).toBe(true)
  })

  it('is false when a real refresh token is present, even expired', () => {
    expect(isClaudeLegacyKeychainBlobUnusable(blob({ refreshToken: 'live-refresh' }), NOW)).toBe(
      false
    )
  })

  it('is false while the access token is still valid', () => {
    expect(isClaudeLegacyKeychainBlobUnusable(blob({ expiresAt: NOW + 60_000 }), NOW)).toBe(false)
  })

  it('is false when expiry is unknown but an access token exists', () => {
    expect(isClaudeLegacyKeychainBlobUnusable(blob({ expiresAt: undefined }), NOW)).toBe(false)
  })

  it('is false for non-credential contents', () => {
    expect(isClaudeLegacyKeychainBlobUnusable('not json', NOW)).toBe(false)
    expect(isClaudeLegacyKeychainBlobUnusable('{}', NOW)).toBe(false)
  })
})

describe('noteLegacyClaudeKeychainSlotBlob', () => {
  let warnSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    setPlatform('darwin')
    vi.clearAllMocks()
    showMessageBoxMock.mockResolvedValue({ response: 0 })
    appListeners.clear()
    const window = fakeWindow()
    windowState.focused = window
    windowState.all = [window]
    resetLegacyClaudeKeychainSlotWarningForTests()
    warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
  })

  afterEach(() => {
    warnSpy.mockRestore()
    if (originalPlatform) {
      Object.defineProperty(process, 'platform', originalPlatform)
    }
  })

  it('warns once across repeated polls of the same broken slot', async () => {
    noteLegacyClaudeKeychainSlotBlob(blob(), NOW)
    noteLegacyClaudeKeychainSlotBlob(blob(), NOW)
    noteLegacyClaudeKeychainSlotBlob(blob(), NOW)
    await vi.waitFor(() => expect(showMessageBoxMock).toHaveBeenCalledTimes(1))
    expect(warnSpy).toHaveBeenCalledTimes(1)
  })

  it('never includes credential material in the diagnostic warning', async () => {
    noteLegacyClaudeKeychainSlotBlob(blob({ accessToken: 'super-secret-access' }), NOW)
    await vi.waitFor(() => expect(showMessageBoxMock).toHaveBeenCalledTimes(1))
    const logged = warnSpy.mock.calls.flat().map(String).join(' ')
    expect(logged).not.toContain('super-secret-access')
  })

  it('says managed accounts are unaffected and points at /login', async () => {
    noteLegacyClaudeKeychainSlotBlob(blob(), NOW)
    await vi.waitFor(() => expect(showMessageBoxMock).toHaveBeenCalledTimes(1))
    const options = dialogOptions() as { message: string; detail: string }
    expect(options.detail).toContain('unaffected')
    expect(options.detail).toContain('/login')
  })

  it('stays quiet for a usable blob', async () => {
    noteLegacyClaudeKeychainSlotBlob(blob({ refreshToken: 'live-refresh' }), NOW)
    await new Promise((resolve) => setImmediate(resolve))
    expect(warnSpy).not.toHaveBeenCalled()
    expect(showMessageBoxMock).not.toHaveBeenCalled()
  })

  it('stays quiet off macOS', async () => {
    setPlatform('linux')
    noteLegacyClaudeKeychainSlotBlob(blob(), NOW)
    await new Promise((resolve) => setImmediate(resolve))
    expect(warnSpy).not.toHaveBeenCalled()
    expect(showMessageBoxMock).not.toHaveBeenCalled()
  })

  it('keeps the diagnostic warning when the dialog is unavailable', async () => {
    showMessageBoxMock.mockRejectedValue(new Error('headless'))
    noteLegacyClaudeKeychainSlotBlob(blob(), NOW)
    await vi.waitFor(() => expect(warnSpy).toHaveBeenCalledTimes(1))
    await new Promise((resolve) => setImmediate(resolve))
  })

  it('keeps the warning line but shows no dialog when Orca does not use the slot', async () => {
    configureLegacyClaudeKeychainSlotWarning({
      isSlotUnusedByOrca: () => true,
      dismissalPath: null
    })
    noteLegacyClaudeKeychainSlotBlob(blob(), NOW)
    await new Promise((resolve) => setImmediate(resolve))
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(showMessageBoxMock).not.toHaveBeenCalled()
  })

  it('says the CLI ended the login on its time limit and offers setup-token', async () => {
    noteLegacyClaudeKeychainSlotBlob(
      blob({ accessToken: '', expiresAt: 0, loginEnded: 'time_limit' }),
      NOW
    )
    await vi.waitFor(() => expect(showMessageBoxMock).toHaveBeenCalledTimes(1))
    const options = dialogOptions() as {
      message: string
      detail: string
      buttons: string[]
    }
    expect(options.message).toContain('time limit')
    expect(options.detail).toContain('/login')
    expect(options.detail).toContain('claude setup-token')
    expect(options.buttons).toEqual(['OK', "Don't show again"])
  })

  // Why: on macOS a message box with no parent window runs a nested runModal loop that left
  // the whole app unresponsive until it was dismissed (ORCA-1680).
  it('attaches the dialog to the focused window instead of showing an app-modal box', async () => {
    const focused = fakeWindow()
    windowState.focused = focused
    windowState.all = [fakeWindow(false), focused]
    noteLegacyClaudeKeychainSlotBlob(blob(), NOW)
    await vi.waitFor(() => expect(showMessageBoxMock).toHaveBeenCalledTimes(1))
    const args = showMessageBoxMock.mock.calls[0] as unknown[]
    expect(args).toHaveLength(2)
    expect(args[0]).toBe(focused)
  })

  it('attaches to a visible window when none is focused', async () => {
    const visible = fakeWindow()
    windowState.focused = null
    windowState.all = [fakeWindow(false), visible]
    noteLegacyClaudeKeychainSlotBlob(blob(), NOW)
    await vi.waitFor(() => expect(showMessageBoxMock).toHaveBeenCalledTimes(1))
    expect(showMessageBoxMock.mock.calls[0][0]).toBe(visible)
  })

  it('waits for a window instead of showing a parentless dialog when none is visible', async () => {
    windowState.focused = null
    windowState.all = [fakeWindow(false)]
    noteLegacyClaudeKeychainSlotBlob(blob(), NOW)
    await new Promise((resolve) => setImmediate(resolve))
    await new Promise((resolve) => setImmediate(resolve))
    expect(warnSpy).toHaveBeenCalledTimes(1)
    expect(showMessageBoxMock).not.toHaveBeenCalled()

    const shown = fakeWindow()
    windowState.focused = shown
    windowState.all = [shown]
    emitApp('browser-window-focus', {}, shown)
    await vi.waitFor(() => expect(showMessageBoxMock).toHaveBeenCalledTimes(1))
    expect(showMessageBoxMock.mock.calls[0][0]).toBe(shown)
  })

  describe("Don't show again", () => {
    let dir: string
    let dismissalPath: string

    beforeEach(() => {
      dir = mkdtempSync(join(tmpdir(), 'orca-legacy-slot-'))
      dismissalPath = join(dir, 'claude-legacy-slot-dismissal.json')
    })

    afterEach(() => {
      rmSync(dir, { recursive: true, force: true })
    })

    function nextRun(): void {
      resetLegacyClaudeKeychainSlotWarningForTests()
      configureLegacyClaudeKeychainSlotWarning({ isSlotUnusedByOrca: () => false, dismissalPath })
    }

    it('silences the same slot across restarts and returns when the slot changes', async () => {
      nextRun()
      showMessageBoxMock.mockResolvedValue({ response: 1 })
      noteLegacyClaudeKeychainSlotBlob(blob(), NOW)
      await vi.waitFor(() => expect(readFileSync(dismissalPath, 'utf8')).toContain('dismissed'))
      expect(readFileSync(dismissalPath, 'utf8')).not.toContain('test-access-value')

      nextRun()
      noteLegacyClaudeKeychainSlotBlob(blob(), NOW)
      await new Promise((resolve) => setImmediate(resolve))
      expect(showMessageBoxMock).toHaveBeenCalledTimes(1)
      expect(warnSpy).toHaveBeenCalledTimes(2)

      nextRun()
      noteLegacyClaudeKeychainSlotBlob(blob({ expiresAt: NOW - 5000 }), NOW)
      await vi.waitFor(() => expect(showMessageBoxMock).toHaveBeenCalledTimes(2))
    })

    it('records nothing when the person only closes the dialog', async () => {
      nextRun()
      noteLegacyClaudeKeychainSlotBlob(blob(), NOW)
      await vi.waitFor(() => expect(showMessageBoxMock).toHaveBeenCalledTimes(1))
      await new Promise((resolve) => setImmediate(resolve))

      nextRun()
      noteLegacyClaudeKeychainSlotBlob(blob(), NOW)
      await vi.waitFor(() => expect(showMessageBoxMock).toHaveBeenCalledTimes(2))
    })
  })
})
