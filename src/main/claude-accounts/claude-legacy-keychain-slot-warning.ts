import { readFileSync } from 'node:fs'
import type { BrowserWindow } from 'electron'
import { translateMain } from '../i18n/main-i18n'
import { writeFileAtomically } from '../codex-accounts/fs-utils'
import { parseClaudeOauthBlob, readRefreshToken } from './oauth-refresh'

// Why: once per run, like the refresh-chain alias warning — the usage poll
// re-observes the same broken slot every cycle and must not re-prompt.
let warnedUnusableSlot = false

type LegacySlotWarningContext = {
  /** True when no managed account or selection of Orca's depends on the machine-wide login. */
  isSlotUnusedByOrca: () => boolean
  /** Where "Don't show again" records the slot it was given for; null keeps it in memory only. */
  dismissalPath: string | null
}

let context: LegacySlotWarningContext = { isSlotUnusedByOrca: () => false, dismissalPath: null }

export function configureLegacyClaudeKeychainSlotWarning(next: LegacySlotWarningContext): void {
  context = next
}

/**
 * Whether a machine-wide `Claude Code-credentials` blob can no longer
 * authenticate anything: it parses, holds no usable refresh token (missing,
 * empty, or blank — the measured breakage is a present-but-empty value), and
 * its access token is absent or already past its recorded expiry. A blob with
 * an access token but no expiry is left alone: not provably dead.
 */
export function isClaudeLegacyKeychainBlobUnusable(
  credentialsJson: string,
  now: number = Date.now()
): boolean {
  const oauth = parseClaudeOauthBlob(credentialsJson)
  if (!oauth || readRefreshToken(credentialsJson) !== null) {
    return false
  }
  const accessToken = oauth.accessToken
  if (typeof accessToken !== 'string' || accessToken.trim() === '') {
    return true
  }
  const expiresAt = oauth.expiresAt
  return typeof expiresAt === 'number' && Number.isFinite(expiresAt) && expiresAt <= now
}

/** The CLI's own reason for ending the login, e.g. `time_limit`, wherever it recorded it. */
function readLoginEndedReason(credentialsJson: string): string | null {
  try {
    const parsed = JSON.parse(credentialsJson) as {
      loginEnded?: unknown
      claudeAiOauth?: { loginEnded?: unknown }
    }
    const reason = parsed?.claudeAiOauth?.loginEnded ?? parsed?.loginEnded
    return typeof reason === 'string' && reason.trim() !== '' ? reason.trim() : null
  } catch {
    return null
  }
}

// Why only non-secret fields: the dismissal must outlive a restart and end when the CLI
// rewrites the slot, without the token ever being hashed or persisted.
function slotFingerprint(credentialsJson: string): string {
  const oauth = parseClaudeOauthBlob(credentialsJson)
  const accessToken = oauth?.accessToken
  return JSON.stringify({
    expiresAt: typeof oauth?.expiresAt === 'number' ? oauth.expiresAt : null,
    hasAccessToken: typeof accessToken === 'string' && accessToken.trim() !== '',
    loginEnded: readLoginEndedReason(credentialsJson)
  })
}

function readDismissedFingerprint(): string | null {
  if (!context.dismissalPath) {
    return null
  }
  try {
    const parsed = JSON.parse(readFileSync(context.dismissalPath, 'utf8')) as {
      dismissedSlotFingerprint?: unknown
    }
    return typeof parsed.dismissedSlotFingerprint === 'string'
      ? parsed.dismissedSlotFingerprint
      : null
  } catch {
    return null
  }
}

function recordDismissal(fingerprint: string): void {
  if (!context.dismissalPath) {
    return
  }
  try {
    writeFileAtomically(
      context.dismissalPath,
      `${JSON.stringify({ dismissedSlotFingerprint: fingerprint }, null, 2)}\n`
    )
  } catch {
    // Best-effort: losing the dismissal only means the dialog can show once more.
  }
}

/**
 * Record an observation of the machine-wide (unsuffixed) keychain slot's blob.
 * When the blob is unusable, log it once per run, and show the dialog only when
 * Orca still depends on that login and the person has not dismissed this slot.
 * Detection and guidance only — Orca never writes credentials into this slot
 * on a managed account's behalf (the cross-identity write removed in a5dd8e8c5).
 */
export function noteLegacyClaudeKeychainSlotBlob(
  credentialsJson: string,
  now: number = Date.now()
): void {
  if (process.platform !== 'darwin' || warnedUnusableSlot) {
    return
  }
  if (!isClaudeLegacyKeychainBlobUnusable(credentialsJson, now)) {
    return
  }
  warnedUnusableSlot = true
  console.warn(
    '[claude-legacy-keychain] The machine-wide Claude Code-credentials item cannot refresh (no usable refresh token). Managed accounts are unaffected; one /login from a plain `claude` outside Orca Lab restores it.'
  )
  if (context.isSlotUnusedByOrca()) {
    return
  }
  const fingerprint = slotFingerprint(credentialsJson)
  if (readDismissedFingerprint() === fingerprint) {
    return
  }
  void showUnusableSlotDialog(readLoginEndedReason(credentialsJson), fingerprint)
}

function findVisibleWindow(windows: typeof BrowserWindow): BrowserWindow | null {
  const focused = windows.getFocusedWindow()
  if (focused && !focused.isDestroyed() && focused.isVisible()) {
    return focused
  }
  return (
    windows.getAllWindows().find((window) => !window.isDestroyed() && window.isVisible()) ?? null
  )
}

async function showUnusableSlotDialog(
  loginEndedReason: string | null,
  fingerprint: string
): Promise<void> {
  try {
    const electron = await import('electron')
    // Why: with no visible parent, macOS runs the box in a nested runModal loop that froze the
    // whole app until it was dismissed (ORCA-1680); a sheet on a visible window does not.
    const parent = findVisibleWindow(electron.BrowserWindow)
    if (!parent) {
      electron.app.once('browser-window-focus', () => {
        void showUnusableSlotDialog(loginEndedReason, fingerprint)
      })
      return
    }
    const { response } = await electron.dialog.showMessageBox(parent, {
      type: 'warning',
      title: translateMain('claudeAuth.legacySlotUnusable.title', 'Claude login needs repair'),
      message:
        loginEndedReason === 'time_limit'
          ? translateMain(
              'claudeAuth.legacySlotUnusable.messageTimeLimit',
              'Claude Code ended the system-wide login when it reached its time limit.'
            )
          : translateMain(
              'claudeAuth.legacySlotUnusable.message',
              'The system-wide Claude Code login is no longer usable.'
            ),
      detail: translateMain(
        'claudeAuth.legacySlotUnusable.detail',
        'Your Orca Lab-managed Claude accounts are unaffected. To restore the system-wide login, run claude outside Orca Lab and complete /login once. For a login that does not end this way, run claude setup-token and add the long-lived token to an account in Orca Lab.'
      ),
      buttons: [
        translateMain('claudeAuth.legacySlotUnusable.ok', 'OK'),
        translateMain('claudeAuth.legacySlotUnusable.dontShowAgain', "Don't show again")
      ],
      defaultId: 0,
      cancelId: 0
    })
    if (response === 1) {
      recordDismissal(fingerprint)
    }
  } catch {
    // Headless runtimes keep the diagnostic warning.
  }
}

export function resetLegacyClaudeKeychainSlotWarningForTests(): void {
  warnedUnusableSlot = false
  context = { isSlotUnusedByOrca: () => false, dismissalPath: null }
}
