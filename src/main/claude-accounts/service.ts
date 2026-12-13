/* eslint-disable max-lines -- Why: Claude managed accounts need one audited owner
for login, credential capture, Keychain storage, selection, and rate-limit refresh. */
import { createHash, randomUUID } from 'node:crypto'
import { renameManagedAccount } from '../account-display-name'
import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'
import type {
  ClaudeManagedAccount,
  ClaudeManagedAccountSummary,
  ClaudeRateLimitAccountsState
} from '../../shared/managed-account-types'
import type { Store } from '../persistence'
import type { RateLimitService } from '../rate-limits/service'
import { resolveClaudeCommand, resolveCliCommandOrNull } from '../codex-cli/command'
import { hydrateShellPath, mergePathSegments } from '../startup/hydrate-shell-path'
import type { ClaudeRuntimeAuthService } from './runtime-auth-service'
import {
  getClaudeManagedAccountsRoot,
  getOrcaProfilePaths,
  readClaudeManagedAuthFile,
  resolveOwnedClaudeManagedAuthPath,
  writeClaudeManagedAuthFile
} from './managed-auth-path'
import {
  clearMcpServersFromVaultConfig,
  collectGlobalMcpServerEntries,
  collectGlobalMcpServers,
  ensureSelectiveVaultSkills,
  ensureVaultSkillsSymlink,
  listGlobalSkillNames,
  mergeMcpServersIntoVaultConfig,
  removeVaultSkillsSymlink
} from './global-config-inheritance'
import { seedVaultOnboardingCompletion } from './vault-onboarding-seed'
import {
  collectGlobalHooks,
  mergeHooksIntoSettingsObject,
  mergeHooksIntoVaultSettings
} from './plugin-hooks-inheritance'
import type {
  GlobalConfigSyncInventory,
  GlobalConfigSyncSelection,
  PluginHookEntry
} from '../../shared/global-config-sync'
import { getConfigPath } from '../claude/hook-settings'
import { writeHooksJson } from '../agent-hooks/installer-utils'
import {
  deleteActiveClaudeKeychainCredentialsStrict,
  deleteManagedClaudeKeychainCredentials,
  readActiveClaudeKeychainCredentials,
  readActiveClaudeKeychainCredentialsStrict,
  readManagedClaudeKeychainCredentials,
  writeActiveClaudeKeychainCredentials,
  writeManagedClaudeKeychainCredentials
} from './keychain'
import {
  beginClaudeAuthSwitch,
  endClaudeAuthSwitch,
  hasLiveInjectedClaudePtysForAccount,
  hasLiveSharedClaudePtysForAccount
} from './live-pty-gate'
import type { ManagedClaudeAccountMutationIntent } from './managed-claude-account-mutation-policy'
import { runManagedClaudeAccountMutation } from './run-managed-claude-account-mutation'
import {
  closeLiveClaudeTerminalsForAccounts,
  type ClaudePtyTerminator
} from './close-live-claude-terminals'
import { buildClaudeAccountWorktreeUsageReport } from './account-worktree-usage-report'
import { planClaudeWorktreePinReassignment } from './worktree-account-pin-reassignment'
import {
  injectedClaudeLaunchReservations,
  liveInjectedClaudePtyAccounts,
  liveSharedClaudePtyAccounts,
  sharedClaudeLaunchReservations,
  unknownOwnerSharedClaudePtyIds
} from './live-pty-account-state'
import type {
  ClaudeAccountWorktreeUsageReport,
  ClaudeWorktreeAccountReassignment
} from '../../shared/claude-account-worktree-usage'
import {
  findClaudeIdentityInOtherProfiles,
  findDuplicateClaudeAccount
} from './claude-duplicate-account'
import { listClaudeIdentitiesInOtherProfiles } from './claude-profile-account-index'
import { parseWslUncPath } from '../../shared/wsl-paths'
import { toWindowsWslPath } from '../wsl'
import { buildEncodedWslBashCommand } from '../wsl-bash-command'
import { sweepOrphanWslClaudeAuthDirs } from './wsl-orphan-auth-sweep'
import { buildWindowsCommandInvocation } from './windows-command-invocation'
import {
  getClaudeSelectionTargetForAccount,
  getSelectedClaudeAccountIdForTarget,
  normalizeClaudeAccountSelectionTarget,
  normalizeClaudeRuntimeSelection,
  pruneInvalidClaudeRuntimeSelection,
  removeClaudeAccountIdFromSelection,
  setSelectedClaudeAccountIdForTarget,
  type ClaudeAccountSelectionTarget
} from './runtime-selection'
import { configureManagedClaudeRefreshAccounts } from './claude-managed-refresh-chain'
import {
  CLAUDE_LOGIN_HELP_ARGS,
  claudeLoginFlagCache,
  runWithClaudeLoginFallback
} from '../../shared/claude-login-args'
import { assertRefreshChainNotHeldByOtherAccount } from './claude-refresh-chain-ownership'
import {
  applyLongLivedTokenToVaultSettings,
  launchesOnLongLivedToken,
  normalizeLongLivedToken
} from './claude-long-lived-token'
import {
  findAccountStoringLongLivedToken,
  findClaudeAccountNamed,
  normalizeTokenAccountLabel
} from './claude-token-only-account'
import { checkClaudeLongLivedToken } from '../rate-limits/claude-long-lived-token-check'

const LOGIN_TIMEOUT_MS = 180_000
const STATUS_TIMEOUT_MS = 20_000
const MAX_COMMAND_OUTPUT_CHARS = 4_000
const WINDOWS_TASKKILL_TIMEOUT_MS = 5_000
// Claude leaves the login process running after an OAuth denial; fail fast so Settings can clear loading state.
const CLAUDE_AUTH_DENIED_PATTERN =
  /\baccess_denied\b|authorization (?:request )?(?:was )?denied|sign-?in (?:was )?denied|login (?:was )?denied/i

type ClaudeIdentity = {
  email: string | null
  organizationUuid: string | null
  organizationName: string | null
}

type CapturedClaudeAuth = {
  credentialsJson: string
  oauthAccount: unknown
  identity: ClaudeIdentity
}

type ManagedClaudeAuthSnapshot = {
  credentialsJson: string | null
  oauthAccountJson: string | null
}

export type ClaudeAccountAddTarget = {
  runtime?: 'host' | 'wsl'
  wslDistro?: string | null
}

export type ClaudeAccountRemovalOptions = {
  closeLiveTerminals?: boolean
  /** Accounts beyond the removed one whose live terminals block the auth sync. */
  closeLiveTerminalAccountIds?: readonly string[]
  /** Where pinned worktrees land. Omitted or null means the system default. */
  reassignPinnedTo?: string | null
}

export type ClaudeCustomEndpointAccountInput = ClaudeAccountAddTarget & {
  label: string
  baseUrl: string
  token: string
  model?: string | null
  opusModel?: string | null
  sonnetModel?: string | null
  haikuModel?: string | null
  subagentModel?: string | null
}

// Edit variant: token is optional — a blank token keeps the stored one so the
// user can change the URL/model without re-entering the secret.
export type ClaudeCustomEndpointAccountUpdateInput = {
  accountId: string
  label: string
  baseUrl: string
  token?: string | null
  model?: string | null
  opusModel?: string | null
  sonnetModel?: string | null
  haikuModel?: string | null
  subagentModel?: string | null
}

// Current endpoint config for pre-filling the edit dialog. The token is never
// returned; hasToken tells the UI whether one is already stored.
export type ClaudeCustomEndpointAccountConfig = {
  label: string
  baseUrl: string
  model: string
  opusModel: string | null
  sonnetModel: string | null
  haikuModel: string | null
  subagentModel: string | null
  hasToken: boolean
}

const DEFAULT_CUSTOM_ENDPOINT_MODEL = 'glm-5.1'
// Why: the claude CLI stalls for minutes on slow GLM responses with the default timeout.
const CUSTOM_ENDPOINT_API_TIMEOUT_MS = '3000000'

export type ClaudeAccountImportOptions = ClaudeAccountAddTarget & {
  previousLegacyCredentialsSha256?: string | null
}

type ManagedClaudeAuthLocation = {
  managedAuthPath: string
  managedAuthRuntime: 'host' | 'wsl'
  wslDistro: string | null
  wslLinuxAuthPath: string | null
}

class DuplicateClaudeAccountError extends Error {}

function shellQuote(value: string): string {
  return `'${value.replace(/'/g, "'\\''")}'`
}

export class ClaudeAccountService {
  private mutationQueue: Promise<unknown> = Promise.resolve()
  private cancelPendingClaudeLogin: (() => boolean) | null = null

  constructor(
    private readonly store: Store,
    private readonly rateLimits: RateLimitService,
    private readonly runtimeAuth: ClaudeRuntimeAuthService,
    private readonly onWorktreeAccountPinsChanged?: (repoId: string) => void,
    // Why: local-runtime hook to stop a live Claude PTY so removal can delete an
    // account still owned by a terminal; absent on remote runtimes we do not own.
    private readonly terminateLiveClaudePty?: ClaudePtyTerminator
  ) {
    configureManagedClaudeRefreshAccounts(() => this.store.getSettings().claudeManagedAccounts)
  }

  listAccounts(): ClaudeRateLimitAccountsState {
    this.normalizeActiveSelection()
    return this.getSnapshot()
  }

  /** Ownership-checked vault location of one account, for read-only inspection
   *  (which home settings that vault resolved — ORCA-189). Returns null when the
   *  account is gone, lives on WSL, or its path fails the managed-auth check, so
   *  a caller can never be handed a directory Orca does not own. */
  getOwnedManagedAuthPath(accountId: string): string | null {
    const account = this.store
      .getSettings()
      .claudeManagedAccounts.find((entry) => entry.id === accountId)
    if (!account || (account.managedAuthRuntime ?? 'host') !== 'host') {
      return null
    }
    return resolveOwnedClaudeManagedAuthPath(accountId, account.managedAuthPath)
  }

  async addAccount(target?: ClaudeAccountAddTarget): Promise<ClaudeRateLimitAccountsState> {
    return this.serializeMutation(() => this.doAddAccount(target))
  }

  async addCustomEndpointAccount(
    input: ClaudeCustomEndpointAccountInput
  ): Promise<ClaudeRateLimitAccountsState> {
    return this.serializeMutation(() => this.doAddCustomEndpointAccount(input))
  }

  async updateCustomEndpointAccount(
    input: ClaudeCustomEndpointAccountUpdateInput
  ): Promise<ClaudeRateLimitAccountsState> {
    return this.serializeMutation(() =>
      this.withManagedAccountMutation(
        input.accountId,
        () => this.doUpdateCustomEndpointAccount(input),
        'account-record'
      )
    )
  }

  /**
   * Stores (or clears, with null) a `claude setup-token` credential in one account's vault on
   * this host. Launches on that vault then authenticate without refreshing the account's
   * single-use chain (ORCA-1039). `accountSelector` is an account id or email.
   */
  async setLongLivedToken(
    accountSelector: string,
    rawToken: string | null
  ): Promise<ClaudeRateLimitAccountsState> {
    const account = this.resolveOAuthAccountSelector(accountSelector)
    if (rawToken === null && account.tokenOnly) {
      throw new Error('The token is this account’s only sign-in. Remove the account instead.')
    }
    const token = rawToken === null ? null : normalizeLongLivedToken(rawToken)
    return this.serializeMutation(() =>
      this.withManagedAccountMutation(
        account.id,
        async () => this.doSetLongLivedToken(account.id, token),
        'account-record'
      )
    )
  }

  /**
   * Adds an account from a `claude setup-token` credential alone (ORCA-1215). That token cannot
   * read the profile, so `rawLabel` stands in for the email and the vault keeps no stored login.
   */
  async addLongLivedTokenAccount(
    rawLabel: string,
    rawToken: string
  ): Promise<ClaudeRateLimitAccountsState> {
    const label = this.assertLongLivedTokenAccountLabelIsFree(rawLabel)
    const token = normalizeLongLivedToken(rawToken)
    // Why outside the queue: a slow network check must not hold up other account changes.
    if ((await checkClaudeLongLivedToken(token)).state === 'rejected') {
      throw new Error(
        'Claude rejected this token. Run claude setup-token again and use the new one.'
      )
    }
    return this.serializeMutation(() => this.doAddLongLivedTokenAccount(label, token))
  }

  /** Refuses up front a label the token add would refuse, before a sign-in is started. */
  assertLongLivedTokenAccountLabelIsFree(rawLabel: string): string {
    const label = normalizeTokenAccountLabel(rawLabel)
    const taken = findClaudeAccountNamed(this.store.getSettings().claudeManagedAccounts, label)
    if (taken) {
      throw new DuplicateClaudeAccountError(
        `${taken.email} is already added. Set its token from its row instead.`
      )
    }
    return label
  }

  private async doAddLongLivedTokenAccount(
    label: string,
    token: string
  ): Promise<ClaudeRateLimitAccountsState> {
    this.assertLongLivedTokenAccountLabelIsFree(label)
    const previousSettings = this.store.getSettings()
    const holder = findAccountStoringLongLivedToken(previousSettings.claudeManagedAccounts, token)
    if (holder) {
      throw new DuplicateClaudeAccountError(`This token is already stored for ${holder.email}.`)
    }
    const accountId = randomUUID()
    const managedAuth = this.createManagedAuthDir(accountId)
    try {
      const vault = managedAuth.managedAuthPath
      writeClaudeManagedAuthFile(
        vault,
        'settings.json',
        applyLongLivedTokenToVaultSettings(readClaudeManagedAuthFile(vault, 'settings.json'), token)
      )
      this.seedGlobalConfigIntoVault(accountId, vault, managedAuth.managedAuthRuntime)
      // Why: with no stored login, an unseeded vault would open the CLI's login wizard on launch.
      seedVaultOnboardingCompletion(vault)
      const now = Date.now()
      const account: ClaudeManagedAccount = {
        id: accountId,
        email: label,
        managedAuthPath: vault,
        managedAuthRuntime: managedAuth.managedAuthRuntime,
        wslDistro: managedAuth.wslDistro,
        wslLinuxAuthPath: managedAuth.wslLinuxAuthPath,
        authMethod: 'subscription-oauth',
        organizationUuid: null,
        organizationName: null,
        longLivedTokenSetAt: now,
        tokenOnly: true,
        createdAt: now,
        updatedAt: now,
        lastAuthenticatedAt: now
      }
      const selection = normalizeClaudeRuntimeSelection(previousSettings)
      this.store.updateSettings({
        claudeManagedAccounts: [...previousSettings.claudeManagedAccounts, account],
        activeClaudeManagedAccountId: selection.host,
        activeClaudeManagedAccountIdsByRuntime: selection
      })
      this.rateLimits.evictInactiveClaudeCache(accountId)
      return this.getSnapshot()
    } catch (error) {
      this.restoreClaudeSettings(previousSettings)
      await this.safeRemoveManagedAuth(accountId, managedAuth.managedAuthPath)
      throw error
    }
  }

  /** Refuses up front what setLongLivedToken would refuse, before a sign-in is started. */
  resolveLongLivedTokenAccountId(accountSelector: string): string {
    return this.resolveOAuthAccountSelector(accountSelector).id
  }

  private resolveOAuthAccountSelector(selector: string): ClaudeManagedAccount {
    const wanted = selector.trim()
    const accounts = this.store.getSettings().claudeManagedAccounts
    const byId = accounts.find((entry) => entry.id === wanted)
    const byEmail = accounts.filter(
      (entry) => entry.email.trim().toLowerCase() === wanted.toLowerCase()
    )
    if (!byId && byEmail.length > 1) {
      throw new Error('More than one managed Claude account has that email; use its id.')
    }
    const account = byId ?? byEmail[0]
    if (!account) {
      throw new Error('No managed Claude account matches that email or id.')
    }
    if (account.authMethod === 'custom-endpoint') {
      throw new Error('A long-lived token belongs to a Claude sign-in, not a custom endpoint.')
    }
    if ((account.managedAuthRuntime ?? 'host') !== 'host') {
      throw new Error('Long-lived tokens are not supported for WSL accounts yet.')
    }
    return account
  }

  private async doSetLongLivedToken(
    accountId: string,
    token: string | null
  ): Promise<ClaudeRateLimitAccountsState> {
    const account = this.requireAccount(accountId)
    const owned = resolveOwnedClaudeManagedAuthPath(accountId, account.managedAuthPath)
    if (!owned) {
      throw new Error('Managed Claude auth storage is not owned by Orca Lab.')
    }
    writeClaudeManagedAuthFile(
      owned,
      'settings.json',
      applyLongLivedTokenToVaultSettings(readClaudeManagedAuthFile(owned, 'settings.json'), token)
    )
    const now = Date.now()
    const settings = this.store.getSettings()
    this.store.updateSettings({
      claudeManagedAccounts: settings.claudeManagedAccounts.map((entry) =>
        entry.id === accountId
          ? { ...entry, longLivedTokenSetAt: token === null ? null : now, updatedAt: now }
          : entry
      )
    })
    return this.getSnapshot()
  }

  /** Returns the current endpoint config (never the token) to pre-fill the edit dialog. */
  getCustomEndpointAccountConfig(accountId: string): ClaudeCustomEndpointAccountConfig {
    const account = this.requireAccount(accountId)
    if (account.authMethod !== 'custom-endpoint') {
      throw new Error('Only custom endpoint accounts have an editable endpoint config.')
    }
    const owned = this.resolveOwnedEndpointVault(account)
    const env = owned ? this.readVaultEnv(owned) : {}
    const str = (value: unknown): string | null =>
      typeof value === 'string' && value.trim() !== '' ? value : null
    return {
      label: account.endpointLabel ?? account.email,
      baseUrl: account.endpointBaseUrl ?? str(env.ANTHROPIC_BASE_URL) ?? '',
      model: account.endpointModel ?? str(env.ANTHROPIC_MODEL) ?? '',
      opusModel: str(env.ANTHROPIC_DEFAULT_OPUS_MODEL),
      sonnetModel: str(env.ANTHROPIC_DEFAULT_SONNET_MODEL),
      haikuModel: str(env.ANTHROPIC_DEFAULT_HAIKU_MODEL),
      subagentModel: str(env.CLAUDE_CODE_SUBAGENT_MODEL),
      hasToken: str(env.ANTHROPIC_AUTH_TOKEN) !== null
    }
  }

  /**
   * Adds a managed Claude account from an already-authenticated `CLAUDE_CONFIG_DIR`
   * instead of driving the interactive browser login here. Enables the
   * `orca account add` CLI to run `claude login` in the user's own terminal on a
   * headless host, then register the captured credentials without a desktop GUI.
   */
  async addAccountFromConfigDir(
    configDir: string,
    options?: ClaudeAccountImportOptions
  ): Promise<ClaudeRateLimitAccountsState> {
    return this.serializeMutation(() => this.doAddAccountFromConfigDir(configDir, options))
  }

  async reauthenticateAccount(accountId: string): Promise<ClaudeRateLimitAccountsState> {
    return this.serializeMutation(() =>
      this.withManagedAccountMutation(accountId, () => this.doReauthenticateAccount(accountId))
    )
  }

  /**
   * Re-authenticates in place from a `CLAUDE_CONFIG_DIR` this host already signed
   * into, for a caller with no browser on it. Keeps the vault (so worktree pins
   * survive), the rollback and the identity check of the interactive flow.
   */
  async reauthenticateAccountFromConfigDir(
    accountId: string,
    configDir: string
  ): Promise<ClaudeRateLimitAccountsState> {
    return this.serializeMutation(() =>
      this.withManagedAccountMutation(accountId, () =>
        this.doReauthenticateAccount(accountId, configDir)
      )
    )
  }

  async removeAccount(
    accountId: string,
    options: ClaudeAccountRemovalOptions = {}
  ): Promise<ClaudeRateLimitAccountsState> {
    const reassignTo = this.resolveReassignmentDestination(accountId, options.reassignPinnedTo)
    return this.serializeMutation(async () => {
      if (options.closeLiveTerminals) {
        // Why: killing live terminals must happen before the managed-mutation lock,
        // which itself refuses to open while the account has live PTYs.
        await this.closeLiveClaudeTerminals([
          accountId,
          ...(options.closeLiveTerminalAccountIds ?? [])
        ])
      }
      return this.withManagedAccountMutation(
        accountId,
        () => this.doRemoveAccount(accountId, reassignTo),
        'account-record'
      )
    })
  }

  /** The name shown for this account; null goes back to its email. */
  async renameAccount(
    accountId: string,
    displayName: string | null
  ): Promise<ClaudeRateLimitAccountsState> {
    return this.serializeMutation(async () => {
      const accounts = this.store.getSettings().claudeManagedAccounts
      this.store.updateSettings({
        claudeManagedAccounts: renameManagedAccount(accounts, accountId, displayName)
      })
      return this.getSnapshot()
    })
  }

  /** Report which worktrees use an account, which of them are live right now, and
   *  what else still blocks the change. Powers the reassign dialog in Settings. */
  getAccountWorktreeUsageReport(accountId: string): ClaudeAccountWorktreeUsageReport {
    const settings = this.store.getSettings()
    const account = settings.claudeManagedAccounts.find((entry) => entry.id === accountId)
    return buildClaudeAccountWorktreeUsageReport({
      accountId,
      worktreeMeta: this.store.getAllWorktreeMeta(),
      liveInjectedPtyAccounts: liveInjectedClaudePtyAccounts,
      liveSharedPtyAccounts: liveSharedClaudePtyAccounts,
      unknownOwnerSharedPtyIds: unknownOwnerSharedClaudePtyIds,
      injectedLaunchReservations: injectedClaudeLaunchReservations,
      sharedLaunchReservations: sharedClaudeLaunchReservations,
      activeAccountId: account
        ? getSelectedClaudeAccountIdForTarget(settings, getClaudeSelectionTargetForAccount(account))
        : settings.activeClaudeManagedAccountId
    })
  }

  /** Close the live terminals that block an account change, then either move
   *  every pin onto another account (or the system default) or leave the pins
   *  untouched — a re-auth of the same account needs the close, not the move. */
  async reassignWorktreeAccountPins(
    request: ClaudeWorktreeAccountReassignment
  ): Promise<ClaudeRateLimitAccountsState> {
    const toAccountId =
      request.intent === 'keep-pins'
        ? null
        : this.resolveReassignmentDestination(request.fromAccountId, request.toAccountId)
    return this.serializeMutation(async () => {
      if (request.closeLiveTerminals) {
        await this.closeLiveClaudeTerminals([
          request.fromAccountId,
          ...(request.closeLiveTerminalAccountIds ?? [])
        ])
      }
      if (request.intent === 'keep-pins') {
        return this.getSnapshot()
      }
      const plan = planClaudeWorktreePinReassignment(
        this.store.getAllWorktreeMeta(),
        request.fromAccountId,
        toAccountId
      )
      if (plan.worktreeIds.length > 0) {
        this.commitClaudeAccountState({}, plan.pins)
        this.notifyWorktreeAccountPinsChanged(plan.repoIds)
      }
      return this.getSnapshot()
    })
  }

  /** `undefined` keeps the caller's default (clear the pin); an explicit id must
   *  name a different account that still exists once the change lands. */
  private resolveReassignmentDestination(
    fromAccountId: string,
    toAccountId: string | null | undefined
  ): string | null {
    if (toAccountId === undefined || toAccountId === null) {
      return null
    }
    if (toAccountId === fromAccountId) {
      throw new Error('Pick a different Claude account to reassign these worktrees to.')
    }
    if (!this.store.getSettings().claudeManagedAccounts.some((entry) => entry.id === toAccountId)) {
      throw new Error('That Claude account no longer exists.')
    }
    return toAccountId
  }

  private notifyWorktreeAccountPinsChanged(repoIds: readonly string[]): void {
    for (const repoId of repoIds) {
      try {
        this.onWorktreeAccountPinsChanged?.(repoId)
      } catch (error) {
        // Why: renderer invalidation is best-effort after the durable pin write;
        // an event delivery failure must not undo the committed reassignment.
        console.warn('[claude-accounts] Failed to notify reassigned worktree pins:', error)
      }
    }
  }

  private async closeLiveClaudeTerminals(accountIds: readonly string[]): Promise<void> {
    if (!this.terminateLiveClaudePty) {
      throw new Error('Closing live Claude terminals is not supported in this runtime.')
    }
    await closeLiveClaudeTerminalsForAccounts(accountIds, this.terminateLiveClaudePty)
  }

  async selectAccount(accountId: string | null): Promise<ClaudeRateLimitAccountsState> {
    return this.selectAccountForTarget(accountId)
  }

  async selectAccountForTarget(
    accountId: string | null,
    target?: ClaudeAccountSelectionTarget
  ): Promise<ClaudeRateLimitAccountsState> {
    return this.serializeMutation(() =>
      accountId
        ? runManagedClaudeAccountMutation(
            accountId,
            () => this.doSelectAccount(accountId, target),
            {
              intent: 'shared-auth',
              allowLiveInjectedPtys: this.vaultTerminalsSurviveSharedLoginSwitch(accountId)
            }
          )
        : this.doSelectAccount(accountId, target)
    )
  }

  // Why: selecting writes the account's stored login into the shared ~/.claude. A vault
  // terminal on a long-lived token never reads that login or refreshes its chain (ORCA-1593).
  private vaultTerminalsSurviveSharedLoginSwitch(accountId: string): boolean {
    const account = this.store
      .getSettings()
      .claudeManagedAccounts.find((entry) => entry.id === accountId)
    return account ? launchesOnLongLivedToken(account) : false
  }

  cancelPendingLogin(): boolean {
    return this.cancelPendingClaudeLogin?.() ?? false
  }

  private serializeMutation<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.mutationQueue.then(fn, fn)
    this.mutationQueue = next.catch(() => {})
    return next
  }

  private async withManagedAccountMutation<T>(
    accountId: string,
    operation: () => Promise<T>,
    intent: ManagedClaudeAccountMutationIntent = 'shared-auth'
  ): Promise<T> {
    return runManagedClaudeAccountMutation(accountId, operation, { intent })
  }

  private async doAddAccount(
    target?: ClaudeAccountAddTarget
  ): Promise<ClaudeRateLimitAccountsState> {
    const accountId = randomUUID()
    const managedAuth = this.createManagedAuthDir(accountId, target)
    const previousSettings = this.store.getSettings()
    try {
      const captured = await this.runClaudeLoginAndCapture(managedAuth)
      return await this.persistCapturedClaudeAccount(
        accountId,
        managedAuth,
        previousSettings,
        captured
      )
    } catch (error) {
      await this.cleanupFailedAdd(accountId, managedAuth.managedAuthPath, previousSettings, error)
      throw error
    }
  }

  private async doAddAccountFromConfigDir(
    configDir: string,
    options?: ClaudeAccountImportOptions
  ): Promise<ClaudeRateLimitAccountsState> {
    const accountId = randomUUID()
    const managedAuth = this.createManagedAuthDir(accountId, options)
    const previousSettings = this.store.getSettings()
    try {
      const captured = await this.captureFromExistingConfigDir(
        configDir,
        options?.previousLegacyCredentialsSha256
      )
      return await this.persistCapturedClaudeAccount(
        accountId,
        managedAuth,
        previousSettings,
        captured
      )
    } catch (error) {
      await this.cleanupFailedAdd(accountId, managedAuth.managedAuthPath, previousSettings, error)
      throw error
    }
  }

  // Why: capture credentials from a CLAUDE_CONFIG_DIR the caller already
  // authenticated (e.g. a temp dir the CLI ran `claude login` into), mirroring
  // runClaudeLoginAndCapture's capture step but without spawning the interactive
  // login. On Linux/Windows the credentials live in a plaintext `.credentials.json`.
  private async captureFromExistingConfigDir(
    configDir: string,
    previousLegacyCredentialsSha256?: string | null
  ): Promise<CapturedClaudeAuth> {
    const trimmed = configDir.trim()
    if (!trimmed) {
      throw new Error('A Claude config directory path is required.')
    }
    const resolvedDir = resolve(trimmed)
    // Why: macOS keeps Claude credentials in the Keychain rather than a file, so
    // only require `.credentials.json` off-darwin; captureAuthFromConfigDir reads
    // the scoped Keychain item on macOS.
    if (process.platform !== 'darwin' && !existsSync(join(resolvedDir, '.credentials.json'))) {
      throw new Error(
        `No Claude credentials found in ${resolvedDir}. Run \`claude login\` into this directory first.`
      )
    }
    // Why: `allowFailure` covers a non-zero exit but not a spawn error, and unlike
    // the GUI flow nothing has run `claude` in this process yet — a daemon started
    // with a minimal PATH (launchd/systemd) would hard-fail an add the user already
    // signed in for. Identity still resolves from the config dir's oauthAccount.
    let status = ''
    try {
      status = await this.runClaudeCommand(
        ['auth', 'status', '--json'],
        { windowsPath: resolvedDir, linuxPath: null, wslDistro: null },
        STATUS_TIMEOUT_MS,
        { allowFailure: true }
      )
    } catch (error) {
      console.warn('[claude-accounts] Could not read `claude auth status`:', error)
    }
    // Why: this post-login RPC did not observe the legacy Keychain value before
    // login unless the CLI supplied its one-way pre-login credential baseline.
    const currentLegacyKeychain = await readActiveClaudeKeychainCredentialsStrict()
    return this.captureAuthFromConfigDir(
      resolvedDir,
      status,
      currentLegacyKeychain,
      previousLegacyCredentialsSha256
    )
  }

  private async persistCapturedClaudeAccount(
    accountId: string,
    managedAuth: ManagedClaudeAuthLocation,
    previousSettings: ReturnType<Store['getSettings']>,
    captured: CapturedClaudeAuth
  ): Promise<ClaudeRateLimitAccountsState> {
    if (!captured.identity.email) {
      throw new Error('Claude login completed, but Orca Lab could not resolve the account email.')
    }
    // Why: duplicate rows confuse selection and rate-limit tracking; re-authentication
    // is the supported way to refresh an account that is already managed.
    if (
      // Why: a custom-endpoint label is a free-form string, not an OAuth identity;
      // it must never block adding the real account of that email.
      findDuplicateClaudeAccount(
        previousSettings.claudeManagedAccounts.filter(
          (account) => account.authMethod !== 'custom-endpoint'
        ),
        {
          email: captured.identity.email,
          organizationUuid: captured.identity.organizationUuid,
          managedAuthRuntime: managedAuth.managedAuthRuntime,
          wslDistro: managedAuth.wslDistro
        }
      )
    ) {
      throw new DuplicateClaudeAccountError('This Claude account is already added.')
    }
    this.assertClaudeIdentityIsFreeAcrossProfiles(managedAuth, captured)
    await this.writeManagedAuth(accountId, managedAuth.managedAuthPath, captured)
    // Inherit the user's global MCP servers + skills into the new vault so a
    // pinned account starts with the same tooling as the global config.
    this.seedGlobalConfigIntoVault(
      accountId,
      managedAuth.managedAuthPath,
      managedAuth.managedAuthRuntime
    )

    const now = Date.now()
    const account: ClaudeManagedAccount = {
      id: accountId,
      email: captured.identity.email,
      managedAuthPath: managedAuth.managedAuthPath,
      managedAuthRuntime: managedAuth.managedAuthRuntime,
      wslDistro: managedAuth.wslDistro,
      wslLinuxAuthPath: managedAuth.wslLinuxAuthPath,
      authMethod: 'subscription-oauth',
      organizationUuid: captured.identity.organizationUuid,
      organizationName: captured.identity.organizationName,
      createdAt: now,
      updatedAt: now,
      lastAuthenticatedAt: now
    }

    const selection = normalizeClaudeRuntimeSelection(previousSettings)
    this.store.updateSettings({
      claudeManagedAccounts: [...previousSettings.claudeManagedAccounts, account],
      activeClaudeManagedAccountId: selection.host,
      activeClaudeManagedAccountIdsByRuntime: selection
    })
    this.runtimeAuth.clearLastWrittenCredentialsJson(accountId)
    this.rateLimits.evictInactiveClaudeCache(accountId)
    return this.getSnapshot()
  }

  // Why an add is refused and not merged: both profiles would keep their own copy of one
  // single-use refresh chain, and whichever rotates first logs the other's live session out.
  private assertClaudeIdentityIsFreeAcrossProfiles(
    managedAuth: ManagedClaudeAuthLocation,
    captured: CapturedClaudeAuth
  ): void {
    if (managedAuth.managedAuthRuntime !== 'host') {
      return
    }
    const { profilesRoot, currentProfilePath } = getOrcaProfilePaths()
    const match = findClaudeIdentityInOtherProfiles(
      listClaudeIdentitiesInOtherProfiles(profilesRoot, currentProfilePath),
      { email: captured.identity.email, organizationUuid: captured.identity.organizationUuid }
    )
    if (match) {
      throw new DuplicateClaudeAccountError(
        `This Claude account is already added in the "${match.profileName}" Orca profile. Both copies would share one sign-in and log each other out — remove it there first, or sign in with a different account.`
      )
    }
  }

  private async rollbackAddAccount(
    accountId: string,
    managedAuthPath: string,
    previousSettings: ReturnType<Store['getSettings']>
  ): Promise<void> {
    this.restoreClaudeSettings(previousSettings)
    // Why: rollback is best-effort — a failed rematerialization must not skip the
    // managed-auth cleanup below, and the caller rethrows the original add error.
    try {
      await this.runtimeAuth.forceMaterializeCurrentSelectionForRollback()
    } catch (rollbackError) {
      console.warn('[claude-accounts] Rollback rematerialization failed:', rollbackError)
    }
    await this.safeRemoveManagedAuth(accountId, managedAuthPath)
  }

  private async cleanupFailedAdd(
    accountId: string,
    managedAuthPath: string,
    previousSettings: ReturnType<Store['getSettings']>,
    error: unknown
  ): Promise<void> {
    if (error instanceof DuplicateClaudeAccountError) {
      // Why: duplicate detection precedes writes; rollback I/O could only mask
      // the useful duplicate-account error.
      await this.safeRemoveManagedAuth(accountId, managedAuthPath)
      return
    }
    await this.rollbackAddAccount(accountId, managedAuthPath, previousSettings)
  }

  private async doAddCustomEndpointAccount(
    input: ClaudeCustomEndpointAccountInput
  ): Promise<ClaudeRateLimitAccountsState> {
    const label = input.label.trim()
    if (!label) {
      throw new Error('Enter a label for the custom endpoint account.')
    }
    const baseUrl = input.baseUrl.trim()
    if (!this.isHttpUrl(baseUrl)) {
      throw new Error('The endpoint base URL must be a valid http(s) URL.')
    }
    const token = input.token.trim()
    if (!token) {
      throw new Error('Enter the endpoint API token.')
    }
    const model = this.normalizeModelName(input.model) ?? DEFAULT_CUSTOM_ENDPOINT_MODEL
    // Why: Claude Code resolves /model opus|sonnet|haiku, background tasks (haiku),
    // and subagents from these env vars, so mapping them enables in-session switching.
    const opusModel = this.normalizeModelName(input.opusModel)
    const sonnetModel = this.normalizeModelName(input.sonnetModel)
    const haikuModel = this.normalizeModelName(input.haikuModel)
    const subagentModel = this.normalizeModelName(input.subagentModel)
    const previousSettings = this.store.getSettings()
    // Why: the label is the account's display identity; two identical labels
    // would be indistinguishable in the switcher and the Assign Account menu.
    if (
      previousSettings.claudeManagedAccounts.some(
        (account) =>
          account.authMethod === 'custom-endpoint' &&
          account.email.trim().toLowerCase() === label.toLowerCase()
      )
    ) {
      throw new Error('A custom endpoint account with this label already exists.')
    }

    const accountId = randomUUID()
    // Why the target: a WSL repo only launches an account whose vault lives in that distro.
    const managedAuth = this.createManagedAuthDir(accountId, {
      runtime: input.runtime,
      wslDistro: input.wslDistro
    })
    try {
      // Why: the claude CLI reads this env at startup from CLAUDE_CONFIG_DIR;
      // the token lives only here (mode 600), never in Orca settings.
      writeClaudeManagedAuthFile(
        managedAuth.managedAuthPath,
        'settings.json',
        `${JSON.stringify(
          {
            env: {
              ANTHROPIC_BASE_URL: baseUrl,
              ANTHROPIC_AUTH_TOKEN: token,
              ANTHROPIC_MODEL: model,
              ...(opusModel !== null && { ANTHROPIC_DEFAULT_OPUS_MODEL: opusModel }),
              ...(sonnetModel !== null && { ANTHROPIC_DEFAULT_SONNET_MODEL: sonnetModel }),
              ...(haikuModel !== null && { ANTHROPIC_DEFAULT_HAIKU_MODEL: haikuModel }),
              ...(subagentModel !== null && { CLAUDE_CODE_SUBAGENT_MODEL: subagentModel }),
              API_TIMEOUT_MS: CUSTOM_ENDPOINT_API_TIMEOUT_MS
            }
          },
          null,
          2
        )}\n`
      )
      // Inherit the user's global MCP servers + skills into the new vault so a
      // pinned custom-endpoint account starts with the same tooling.
      this.seedGlobalConfigIntoVault(
        accountId,
        managedAuth.managedAuthPath,
        managedAuth.managedAuthRuntime
      )

      const now = Date.now()
      const account: ClaudeManagedAccount = {
        id: accountId,
        email: label,
        managedAuthPath: managedAuth.managedAuthPath,
        managedAuthRuntime: managedAuth.managedAuthRuntime,
        wslDistro: managedAuth.wslDistro,
        wslLinuxAuthPath: managedAuth.wslLinuxAuthPath,
        authMethod: 'custom-endpoint',
        organizationUuid: null,
        organizationName: null,
        endpointLabel: label,
        endpointBaseUrl: baseUrl,
        endpointModel: model,
        createdAt: now,
        updatedAt: now,
        lastAuthenticatedAt: now
      }
      const selection = normalizeClaudeRuntimeSelection(previousSettings)
      this.store.updateSettings({
        claudeManagedAccounts: [...previousSettings.claudeManagedAccounts, account],
        activeClaudeManagedAccountId: selection.host,
        activeClaudeManagedAccountIdsByRuntime: selection
      })
      return this.getSnapshot()
    } catch (error) {
      this.restoreClaudeSettings(previousSettings)
      await this.safeRemoveManagedAuth(accountId, managedAuth.managedAuthPath)
      throw error
    }
  }

  private async doUpdateCustomEndpointAccount(
    input: ClaudeCustomEndpointAccountUpdateInput
  ): Promise<ClaudeRateLimitAccountsState> {
    const account = this.requireAccount(input.accountId)
    if (account.authMethod !== 'custom-endpoint') {
      throw new Error('Only custom endpoint accounts can be edited.')
    }
    const label = input.label.trim()
    if (!label) {
      throw new Error('Enter a label for the custom endpoint account.')
    }
    const baseUrl = input.baseUrl.trim()
    if (!this.isHttpUrl(baseUrl)) {
      throw new Error('The endpoint base URL must be a valid http(s) URL.')
    }
    const model = this.normalizeModelName(input.model) ?? DEFAULT_CUSTOM_ENDPOINT_MODEL
    const opusModel = this.normalizeModelName(input.opusModel)
    const sonnetModel = this.normalizeModelName(input.sonnetModel)
    const haikuModel = this.normalizeModelName(input.haikuModel)
    const subagentModel = this.normalizeModelName(input.subagentModel)

    const previousSettings = this.store.getSettings()
    if (
      previousSettings.claudeManagedAccounts.some(
        (other) =>
          other.id !== input.accountId &&
          other.authMethod === 'custom-endpoint' &&
          other.email.trim().toLowerCase() === label.toLowerCase()
      )
    ) {
      throw new Error('A custom endpoint account with this label already exists.')
    }

    const owned = this.resolveOwnedEndpointVault(account)
    if (!owned) {
      throw new Error('Managed Claude auth storage is not owned by Orca Lab.')
    }

    // Preserve any settings.json keys we did not author (e.g. seeded hooks) and
    // any extra env; only the endpoint fields below are rewritten.
    let existingSettings: Record<string, unknown> = {}
    const existingRaw = readClaudeManagedAuthFile(owned, 'settings.json')
    if (existingRaw) {
      try {
        const parsed: unknown = JSON.parse(existingRaw)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          existingSettings = parsed as Record<string, unknown>
        }
      } catch {
        // Unparseable — rebuild from scratch rather than fail the edit.
      }
    }
    const existingEnv = this.readVaultEnv(owned)
    const providedToken = (input.token ?? '').trim()
    const existingToken =
      typeof existingEnv.ANTHROPIC_AUTH_TOKEN === 'string' ? existingEnv.ANTHROPIC_AUTH_TOKEN : ''
    const token = providedToken || existingToken
    if (!token) {
      throw new Error('Enter the endpoint API token.')
    }

    const nextEnv: Record<string, unknown> = {
      ...existingEnv,
      ANTHROPIC_BASE_URL: baseUrl,
      ANTHROPIC_AUTH_TOKEN: token,
      ANTHROPIC_MODEL: model,
      API_TIMEOUT_MS: CUSTOM_ENDPOINT_API_TIMEOUT_MS
    }
    // A cleared tier field (null) removes the mapping so it falls back to the base model.
    const applyTier = (key: string, value: string | null): void => {
      if (value !== null) {
        nextEnv[key] = value
      } else {
        delete nextEnv[key]
      }
    }
    applyTier('ANTHROPIC_DEFAULT_OPUS_MODEL', opusModel)
    applyTier('ANTHROPIC_DEFAULT_SONNET_MODEL', sonnetModel)
    applyTier('ANTHROPIC_DEFAULT_HAIKU_MODEL', haikuModel)
    applyTier('CLAUDE_CODE_SUBAGENT_MODEL', subagentModel)

    writeClaudeManagedAuthFile(
      owned,
      'settings.json',
      `${JSON.stringify({ ...existingSettings, env: nextEnv }, null, 2)}\n`
    )

    const now = Date.now()
    const updatedAccounts = previousSettings.claudeManagedAccounts.map((other) =>
      other.id === input.accountId
        ? {
            ...other,
            email: label,
            endpointLabel: label,
            endpointBaseUrl: baseUrl,
            endpointModel: model,
            updatedAt: now
          }
        : other
    )
    this.store.updateSettings({ claudeManagedAccounts: updatedAccounts })
    return this.getSnapshot()
  }

  // Why: a WSL vault's ownership is proven inside its distro; the host check knows only the host root.
  private resolveOwnedEndpointVault(account: ClaudeManagedAccount): string | null {
    if (account.managedAuthRuntime !== 'wsl') {
      return resolveOwnedClaudeManagedAuthPath(account.id, account.managedAuthPath)
    }
    try {
      return this.assertManagedAuthPath(account.managedAuthPath, account.id)
    } catch {
      return null
    }
  }

  /** Reads the `env` map from a vault settings.json; {} when absent/unparseable. */
  private readVaultEnv(owned: string): Record<string, unknown> {
    try {
      const raw = readClaudeManagedAuthFile(owned, 'settings.json')
      if (!raw) {
        return {}
      }
      const parsed: unknown = JSON.parse(raw)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const env = (parsed as Record<string, unknown>).env
        if (env && typeof env === 'object' && !Array.isArray(env)) {
          return env as Record<string, unknown>
        }
      }
      return {}
    } catch {
      return {}
    }
  }

  private isHttpUrl(candidate: string): boolean {
    try {
      const parsed = new URL(candidate)
      return parsed.protocol === 'http:' || parsed.protocol === 'https:'
    } catch {
      return false
    }
  }

  private async doReauthenticateAccount(
    accountId: string,
    capturedConfigDir?: string
  ): Promise<ClaudeRateLimitAccountsState> {
    this.assertAccountAuthIsIdle(accountId)
    const account = this.requireAccount(accountId)
    if (account.authMethod === 'custom-endpoint') {
      throw new Error(
        'Custom endpoint accounts have no OAuth re-authentication; edit or re-add the endpoint instead.'
      )
    }
    const managedAuthPath = this.assertManagedAuthPath(account.managedAuthPath, accountId)
    const previousSettings = this.store.getSettings()
    const previousManagedAuth = await this.readManagedAuthSnapshot(accountId, managedAuthPath)
    const captured = capturedConfigDir
      ? await this.captureFromExistingConfigDir(capturedConfigDir)
      : await this.runClaudeLoginAndCapture({
          managedAuthPath,
          managedAuthRuntime: account.managedAuthRuntime ?? 'host',
          wslDistro: account.wslDistro ?? null,
          wslLinuxAuthPath: account.wslLinuxAuthPath ?? null
        })
    if (!captured.identity.email) {
      throw new Error('Claude login completed, but Orca Lab could not resolve the account email.')
    }
    // Why: the browser's active claude.ai SSO session decides whose tokens the login
    // captures; silently adopting a different identity would repoint every worktree
    // pinned to this entry at another person's account.
    // Why a token-only entry adopts the identity: its email is a typed label, never a verified one.
    const identityError = account.tokenOnly
      ? this.findTokenOnlySignInConflict(account, captured)
      : account.email &&
          captured.identity.email.trim().toLowerCase() !== account.email.trim().toLowerCase()
        ? `Claude sign-in returned ${captured.identity.email.trim()}, but this entry is ${account.email}. Sign out of claude.ai in your browser (or use a private window), then re-authenticate as ${account.email}.`
        : null
    if (identityError) {
      try {
        await this.restoreManagedCredentialsSnapshot(
          accountId,
          managedAuthPath,
          previousManagedAuth
        )
        this.restoreManagedOauthSnapshot(accountId, managedAuthPath, previousManagedAuth)
      } catch (rollbackError) {
        console.warn(
          '[claude-accounts] Failed to restore managed auth after identity mismatch:',
          rollbackError
        )
      }
      throw new Error(identityError)
    }

    const settings = this.store.getSettings()
    const now = Date.now()
    const reauthenticatedAccounts = settings.claudeManagedAccounts.map((entry) =>
      entry.id === accountId
        ? {
            ...entry,
            email: captured.identity.email!,
            organizationUuid: captured.identity.organizationUuid,
            organizationName: captured.identity.organizationName,
            ...(entry.tokenOnly ? { tokenOnly: false } : {}),
            updatedAt: now,
            lastAuthenticatedAt: now
          }
        : entry
    )
    let wroteManagedCredentials = false
    try {
      await this.writeManagedOauthAccount(accountId, managedAuthPath, captured.oauthAccount)
      await this.writeManagedCredentials(accountId, managedAuthPath, captured.credentialsJson)
      wroteManagedCredentials = true
      this.store.updateSettings({ claudeManagedAccounts: reauthenticatedAccounts })
      this.runtimeAuth.clearLastWrittenCredentialsJson(accountId)
      this.rateLimits.evictInactiveClaudeCache(accountId)
      this.rateLimits.clearClaudeAccountAuthVerdict(accountId)
      await this.syncRuntimeAuthWithLivePtyGate(getClaudeSelectionTargetForAccount(account))
      await this.rateLimits.refreshForClaudeAccountChange(
        undefined,
        getClaudeSelectionTargetForAccount(account)
      )
      return this.getSnapshot()
    } catch (error) {
      let restoredManagedCredentials = false
      try {
        await this.restoreManagedCredentialsSnapshot(
          accountId,
          managedAuthPath,
          previousManagedAuth
        )
        restoredManagedCredentials = true
      } catch (rollbackError) {
        console.warn(
          '[claude-accounts] Failed to restore managed credentials during rollback:',
          rollbackError
        )
      }
      if (restoredManagedCredentials || !wroteManagedCredentials) {
        try {
          this.restoreManagedOauthSnapshot(accountId, managedAuthPath, previousManagedAuth)
        } catch (rollbackError) {
          console.warn(
            '[claude-accounts] Failed to restore managed oauth metadata during rollback:',
            rollbackError
          )
        }
      }
      if (restoredManagedCredentials) {
        this.restoreClaudeSettings(previousSettings)
        await this.runtimeAuth.forceMaterializeCurrentSelectionForRollback()
      } else if (wroteManagedCredentials) {
        this.store.updateSettings({ claudeManagedAccounts: reauthenticatedAccounts })
      } else {
        this.restoreClaudeSettings(previousSettings)
      }
      throw error
    }
  }

  private findTokenOnlySignInConflict(
    account: ClaudeManagedAccount,
    captured: CapturedClaudeAuth
  ): string | null {
    const duplicate = findDuplicateClaudeAccount(
      this.store
        .getSettings()
        .claudeManagedAccounts.filter(
          (entry) => entry.id !== account.id && entry.authMethod !== 'custom-endpoint'
        ),
      {
        email: captured.identity.email,
        organizationUuid: captured.identity.organizationUuid,
        managedAuthRuntime: account.managedAuthRuntime ?? 'host',
        wslDistro: account.wslDistro ?? null
      }
    )
    return duplicate
      ? `Claude sign-in returned ${duplicate.email}, which is already added. Sign in as another account, or remove ${account.email} and set the token on ${duplicate.email}.`
      : null
  }

  private async doRemoveAccount(
    accountId: string,
    reassignPinnedTo: string | null
  ): Promise<ClaudeRateLimitAccountsState> {
    this.assertAccountAuthIsIdle(accountId)
    const account = this.requireAccount(accountId)
    const settings = this.store.getSettings()
    const nextAccounts = settings.claudeManagedAccounts.filter((entry) => entry.id !== accountId)
    const nextSelection = removeClaudeAccountIdFromSelection(
      normalizeClaudeRuntimeSelection(settings),
      accountId
    )
    const nextActiveId =
      settings.activeClaudeManagedAccountId === accountId ? null : nextSelection.host
    const previousManagedAuth = await this.readManagedAuthSnapshot(
      accountId,
      account.managedAuthPath
    )
    let restoredPins: Record<string, string | null> = {}
    let removalCommitted = false
    let credentialRemovalStarted = false
    let affectedRepoIds: string[] = []

    try {
      if (
        getSelectedClaudeAccountIdForTarget(
          settings,
          getClaudeSelectionTargetForAccount(account)
        ) === accountId
      ) {
        this.store.updateSettings({
          activeClaudeManagedAccountId: nextActiveId,
          activeClaudeManagedAccountIdsByRuntime: nextSelection
        })
        await this.syncRuntimeAuthWithLivePtyGate(getClaudeSelectionTargetForAccount(account))
      }
      // Why: deleting an inactive account changes no shared auth, so an unrelated launch can proceed.
      // Why: worktree creation can finish while account removal awaits auth sync.
      // Snapshot pins at the durable commit boundary so none can escape cleanup.
      // Why: the destination must still exist after this removal commits, or the
      // pin would resurrect a dead account id the next launch has to normalize away.
      const reassignedPinAccountId = nextAccounts.some((entry) => entry.id === reassignPinnedTo)
        ? reassignPinnedTo
        : null
      const plan = planClaudeWorktreePinReassignment(
        this.store.getAllWorktreeMeta(),
        accountId,
        reassignedPinAccountId
      )
      affectedRepoIds = plan.repoIds
      restoredPins = Object.fromEntries(plan.worktreeIds.map((id) => [id, accountId]))
      this.commitClaudeAccountState(
        {
          claudeManagedAccounts: nextAccounts,
          activeClaudeManagedAccountId: nextActiveId,
          activeClaudeManagedAccountIdsByRuntime: nextSelection
        },
        plan.pins
      )
      removalCommitted = true
      this.rateLimits.evictInactiveClaudeCache(accountId)
      await this.rateLimits.refreshForClaudeAccountChange(
        getSelectedClaudeAccountIdForTarget(
          settings,
          getClaudeSelectionTargetForAccount(account)
        ) === accountId
          ? accountId
          : undefined,
        getClaudeSelectionTargetForAccount(account)
      )
      credentialRemovalStarted = true
      await this.safeRemoveManagedAuth(accountId, account.managedAuthPath, { strict: true })
      this.notifyWorktreeAccountPinsChanged(affectedRepoIds)
      return this.getSnapshot()
    } catch (error) {
      if (credentialRemovalStarted) {
        try {
          await this.restoreManagedAuthAfterRemoval(account, previousManagedAuth)
        } catch (rollbackError) {
          // Why: never resurrect an account record when its credential rollback
          // failed; the durable removed state remains the safer side of the split.
          throw new AggregateError(
            [error, rollbackError],
            'Claude account removal failed and its credentials could not be restored.'
          )
        }
      }
      if (removalCommitted) {
        this.commitClaudeAccountState(
          {
            claudeManagedAccounts: settings.claudeManagedAccounts,
            activeClaudeManagedAccountId: settings.activeClaudeManagedAccountId,
            activeClaudeManagedAccountIdsByRuntime: settings.activeClaudeManagedAccountIdsByRuntime
          },
          restoredPins
        )
      } else {
        this.restoreClaudeSettings(settings)
      }
      await this.runtimeAuth.forceMaterializeCurrentSelectionForRollback()
      throw error
    }
  }

  private async doSelectAccount(
    accountId: string | null,
    target?: ClaudeAccountSelectionTarget
  ): Promise<ClaudeRateLimitAccountsState> {
    let effectiveTarget = target
    if (accountId !== null) {
      this.assertAccountAuthIsIdle(accountId, {
        allowLiveInjectedPtys: this.vaultTerminalsSurviveSharedLoginSwitch(accountId)
      })
      const account = this.requireAccount(accountId)
      // Why: the shared ~/.claude materialization is credential-based; endpoint
      // accounts carry no Anthropic credentials and only work via per-worktree
      // CLAUDE_CONFIG_DIR injection.
      if (account.authMethod === 'custom-endpoint') {
        throw new Error('Custom endpoint accounts can only be assigned per worktree.')
      }
      const accountTarget = getClaudeSelectionTargetForAccount(account)
      const requestedTarget = normalizeClaudeAccountSelectionTarget(target ?? accountTarget)
      const normalizedAccountTarget = normalizeClaudeAccountSelectionTarget(accountTarget)
      if (
        requestedTarget.runtime !== normalizedAccountTarget.runtime ||
        (requestedTarget.wslDistro !== null &&
          requestedTarget.wslDistro !== normalizedAccountTarget.wslDistro)
      ) {
        throw new Error('That Claude account belongs to a different runtime.')
      }
      effectiveTarget = accountTarget
    }
    const previousSettings = this.store.getSettings()
    const selection = normalizeClaudeRuntimeSelection(previousSettings)
    const outgoingAccountId = getSelectedClaudeAccountIdForTarget(previousSettings, effectiveTarget)
    const applySelection = async (): Promise<ClaudeRateLimitAccountsState> => {
      const nextSelection = setSelectedClaudeAccountIdForTarget(
        selection,
        accountId,
        effectiveTarget
      )
      this.store.updateSettings({
        activeClaudeManagedAccountId:
          effectiveTarget?.runtime === 'wsl' ? nextSelection.host : accountId,
        activeClaudeManagedAccountIdsByRuntime: nextSelection
      })
      try {
        await this.syncRuntimeAuthWithLivePtyGate(effectiveTarget)
        await this.rateLimits.refreshForClaudeAccountChange(outgoingAccountId, effectiveTarget)
        return this.getSnapshot()
      } catch (error) {
        this.restoreClaudeSettings(previousSettings)
        await this.runtimeAuth.forceMaterializeCurrentSelectionForRollback()
        throw error
      }
    }
    // Why: runtime sync can read back and rewrite the account being switched
    // away from, so pinned launches must exclude that account for the full switch.
    return outgoingAccountId
      ? runManagedClaudeAccountMutation(outgoingAccountId, applySelection, {
          allowLiveSharedPtys: true,
          allowLiveInjectedPtys: true
        })
      : applySelection()
  }

  private getSnapshot(): ClaudeRateLimitAccountsState {
    const settings = this.store.getSettings()
    const selection = normalizeClaudeRuntimeSelection(settings)
    return {
      accounts: settings.claudeManagedAccounts
        .map((account) => this.toSummary(account))
        .sort((a, b) => b.updatedAt - a.updatedAt),
      activeAccountId: selection.host,
      activeAccountIdsByRuntime: selection,
      activeModel: this.resolveActiveModelLabel(settings.claudeManagedAccounts, selection.host)
    }
  }

  /** Model label for the active account: live session model for OAuth, fixed endpointModel for custom endpoints. */
  private resolveActiveModelLabel(
    accounts: ClaudeManagedAccount[],
    activeAccountId: string | null
  ): string | null {
    if (!activeAccountId) {
      return null
    }
    const account = accounts.find((entry) => entry.id === activeAccountId)
    if (!account) {
      return null
    }
    if (account.authMethod === 'custom-endpoint') {
      return account.endpointModel ?? null
    }
    const configDir = account.wslLinuxAuthPath ?? account.managedAuthPath
    return this.rateLimits.getActiveClaudeSessionModel(configDir)
  }

  private toSummary(account: ClaudeManagedAccount): ClaudeManagedAccountSummary {
    return {
      id: account.id,
      email: account.email,
      ...(account.displayName ? { displayName: account.displayName } : {}),
      managedAuthRuntime: account.managedAuthRuntime ?? 'host',
      wslDistro: account.wslDistro ?? parseWslUncPath(account.managedAuthPath)?.distro ?? null,
      authMethod: account.authMethod ?? 'unknown',
      organizationUuid: account.organizationUuid ?? null,
      organizationName: account.organizationName ?? null,
      endpointLabel: account.endpointLabel ?? null,
      endpointBaseUrl: account.endpointBaseUrl ?? null,
      endpointModel: account.endpointModel ?? null,
      longLivedTokenSetAt: account.longLivedTokenSetAt ?? null,
      ...(account.tokenOnly ? { tokenOnly: true } : {}),
      createdAt: account.createdAt,
      updatedAt: account.updatedAt,
      lastAuthenticatedAt: account.lastAuthenticatedAt
    }
  }

  private requireAccount(accountId: string): ClaudeManagedAccount {
    const account = this.store
      .getSettings()
      .claudeManagedAccounts.find((entry) => entry.id === accountId)
    if (!account) {
      throw new Error('That Claude account no longer exists.')
    }
    return account
  }

  private assertAccountAuthIsIdle(
    accountId: string,
    options: { allowLiveInjectedPtys?: boolean } = {}
  ): void {
    if (
      (options.allowLiveInjectedPtys || !hasLiveInjectedClaudePtysForAccount(accountId)) &&
      !hasLiveSharedClaudePtysForAccount(accountId)
    ) {
      return
    }
    // Why: any live CLI owns this account's refresh chain; reauth, selecting
    // the same account again, or removal would invalidate that process.
    throw new Error(
      'This Claude account is in use by an assigned worktree. Close its Claude terminal before changing the account.'
    )
  }

  private normalizeActiveSelection(): void {
    const settings = this.store.getSettings()
    const nextSelection = pruneInvalidClaudeRuntimeSelection(
      normalizeClaudeRuntimeSelection(settings),
      settings.claudeManagedAccounts
    )
    if (
      nextSelection.host !== settings.activeClaudeManagedAccountId ||
      JSON.stringify(nextSelection) !== JSON.stringify(normalizeClaudeRuntimeSelection(settings))
    ) {
      this.store.updateSettings({
        activeClaudeManagedAccountId: nextSelection.host,
        activeClaudeManagedAccountIdsByRuntime: nextSelection
      })
    }
  }

  private restoreClaudeSettings(settings: ReturnType<Store['getSettings']>): void {
    this.store.updateSettings({
      claudeManagedAccounts: settings.claudeManagedAccounts,
      activeClaudeManagedAccountId: settings.activeClaudeManagedAccountId,
      activeClaudeManagedAccountIdsByRuntime: settings.activeClaudeManagedAccountIdsByRuntime
    })
  }

  private commitClaudeAccountState(
    settingsUpdates: Parameters<Store['commitClaudeAccountState']>[0],
    worktreeAccountIds: Parameters<Store['commitClaudeAccountState']>[1]
  ): void {
    this.store.commitClaudeAccountState(settingsUpdates, worktreeAccountIds)
  }

  private async syncRuntimeAuthWithLivePtyGate(
    target?: ClaudeAccountSelectionTarget,
    operation?: () => Promise<void>
  ): Promise<void> {
    beginClaudeAuthSwitch()
    try {
      await (operation ? operation() : this.runtimeAuth.syncForCurrentSelection(target))
    } finally {
      endClaudeAuthSwitch()
    }
  }

  private async runClaudeLoginAndCapture(
    location: ManagedClaudeAuthLocation = {
      managedAuthPath: '',
      managedAuthRuntime: 'host',
      wslDistro: null,
      wslLinuxAuthPath: null
    }
  ): Promise<CapturedClaudeAuth> {
    const tempConfig = this.createTemporaryClaudeConfigDir(location)
    const loginAbortController = new AbortController()
    this.cancelPendingClaudeLogin = () => {
      if (loginAbortController.signal.aborted) {
        return false
      }
      loginAbortController.abort()
      return true
    }
    const previousLegacyKeychain = await readActiveClaudeKeychainCredentials()
    let captured: CapturedClaudeAuth | null = null
    let captureError: unknown = null
    let cleanupError: unknown = null
    try {
      if (loginAbortController.signal.aborted) {
        throw new Error('Claude sign-in was cancelled.')
      }
      await runWithClaudeLoginFallback(
        (args) =>
          this.runClaudeCommand([...args], tempConfig, LOGIN_TIMEOUT_MS, {
            signal: loginAbortController.signal,
            keepStdinOpen: true
          }),
        await this.claudeLoginCacheKey(tempConfig),
        claudeLoginFlagCache,
        () =>
          this.runClaudeCommand([...CLAUDE_LOGIN_HELP_ARGS], tempConfig, STATUS_TIMEOUT_MS, {
            allowFailure: true
          })
      )
      this.cancelPendingClaudeLogin = null
      const status = await this.runClaudeCommand(
        ['auth', 'status', '--json'],
        tempConfig,
        STATUS_TIMEOUT_MS,
        { allowFailure: true }
      )
      captured = await this.captureAuthFromConfigDir(
        tempConfig.windowsPath,
        status,
        previousLegacyKeychain
      )
    } catch (error) {
      captureError = error
    } finally {
      if (process.platform === 'darwin') {
        try {
          await deleteActiveClaudeKeychainCredentialsStrict(tempConfig.windowsPath)
        } catch (error) {
          console.warn('[claude-accounts] Failed to clean temporary Claude Keychain item:', error)
        }
      }
      if (process.platform === 'darwin') {
        try {
          // Why: older Claude versions ignored CLAUDE_CONFIG_DIR and wrote the
          // legacy active Keychain item. Preserve that external CLI state.
          await (previousLegacyKeychain
            ? writeActiveClaudeKeychainCredentials(previousLegacyKeychain)
            : deleteActiveClaudeKeychainCredentialsStrict())
        } catch (error) {
          cleanupError = error
        }
      }
      this.removeTemporaryClaudeConfigDir(tempConfig)
      this.cancelPendingClaudeLogin = null
    }
    if (captureError) {
      throw captureError
    }
    if (cleanupError) {
      throw cleanupError
    }
    return captured!
  }

  private createTemporaryClaudeConfigDir(location: ManagedClaudeAuthLocation): {
    windowsPath: string
    linuxPath: string | null
    wslDistro: string | null
  } {
    if (location.managedAuthRuntime !== 'wsl') {
      return {
        windowsPath: mkdtempSync(join(tmpdir(), 'orca-claude-login-')),
        linuxPath: null,
        wslDistro: null
      }
    }
    if (!location.wslDistro) {
      throw new Error('Could not resolve the active WSL distribution for Claude login.')
    }
    const linuxPath = execFileSync(
      'wsl.exe',
      [
        '-d',
        location.wslDistro,
        '--',
        'bash',
        '-lc',
        'mktemp -d "${TMPDIR:-/tmp}/orca-claude-login.XXXXXX"'
      ],
      { encoding: 'utf-8', timeout: 5000 }
    )
      .replaceAll(String.fromCharCode(0), '')
      .trim()
    if (!linuxPath.startsWith('/')) {
      throw new Error('Could not create a temporary WSL Claude login directory.')
    }
    return {
      windowsPath: toWindowsWslPath(linuxPath, location.wslDistro),
      linuxPath,
      wslDistro: location.wslDistro
    }
  }

  private removeTemporaryClaudeConfigDir(tempConfig: {
    windowsPath: string
    linuxPath: string | null
    wslDistro: string | null
  }): void {
    if (tempConfig.linuxPath && tempConfig.wslDistro) {
      try {
        execFileSync(
          'wsl.exe',
          [
            '-d',
            tempConfig.wslDistro,
            '--',
            'bash',
            '-lc',
            `rm -rf -- ${shellQuote(tempConfig.linuxPath)}`
          ],
          { encoding: 'utf-8', timeout: 5000 }
        )
      } catch {
        // Best-effort cleanup.
      }
      return
    }
    rmSync(tempConfig.windowsPath, { recursive: true, force: true })
  }

  private async captureAuthFromConfigDir(
    configDir: string,
    statusOutput: string,
    previousLegacyKeychain: string | null,
    previousLegacyCredentialsSha256?: string | null
  ): Promise<CapturedClaudeAuth> {
    const credentialsJson = await this.readCapturedCredentials(
      configDir,
      previousLegacyKeychain,
      previousLegacyCredentialsSha256
    )
    if (!credentialsJson) {
      throw new Error('Claude login completed, but no OAuth credentials were captured.')
    }
    const oauthAccount = this.readOauthAccountFromConfigDir(configDir)
    const identity = this.resolveIdentity(statusOutput, oauthAccount, credentialsJson)
    return { credentialsJson, oauthAccount, identity }
  }

  private async readCapturedCredentials(
    configDir: string,
    previousLegacyKeychain: string | null,
    previousLegacyCredentialsSha256?: string | null
  ): Promise<string | null> {
    if (process.platform === 'darwin') {
      const scopedCredentialsJson = await readActiveClaudeKeychainCredentialsStrict(configDir)
      if (scopedCredentialsJson) {
        return scopedCredentialsJson
      }
      const legacyCredentialsJson = await readActiveClaudeKeychainCredentialsStrict()
      const legacyChanged =
        previousLegacyCredentialsSha256 === undefined
          ? legacyCredentialsJson !== previousLegacyKeychain
          : legacyCredentialsJson !== null &&
            createHash('sha256').update(legacyCredentialsJson).digest('hex') !==
              previousLegacyCredentialsSha256
      if (legacyCredentialsJson && legacyChanged) {
        return legacyCredentialsJson
      }
    }
    const credentialsPath = join(configDir, '.credentials.json')
    return existsSync(credentialsPath) ? readFileSync(credentialsPath, 'utf-8') : null
  }

  private readOauthAccountFromConfigDir(configDir: string): unknown {
    for (const configPath of [join(configDir, '.claude.json'), join(configDir, '.config.json')]) {
      if (!existsSync(configPath)) {
        continue
      }
      try {
        const parsed = JSON.parse(readFileSync(configPath, 'utf-8')) as Record<string, unknown>
        if (parsed.oauthAccount) {
          return parsed.oauthAccount
        }
      } catch {
        continue
      }
    }
    return null
  }

  private resolveIdentity(
    statusOutput: string,
    oauthAccount: unknown,
    credentialsJson: string
  ): ClaudeIdentity {
    const status = this.parseJsonObject(statusOutput)
    const oauth = this.asRecord(oauthAccount)
    const credentials = this.parseJsonObject(credentialsJson)
    const credentialOauth = this.asRecord(credentials?.claudeAiOauth)

    return {
      email: this.normalizeField(
        this.readString(status, 'email') ??
          this.readString(oauth, 'emailAddress') ??
          this.readString(oauth, 'email') ??
          this.readString(credentialOauth, 'email')
      ),
      organizationUuid: this.normalizeField(
        this.readString(status, 'organizationUuid') ??
          this.readString(status, 'organizationId') ??
          this.readString(oauth, 'organizationUuid') ??
          this.readString(oauth, 'organizationId')
      ),
      organizationName: this.normalizeField(
        this.readString(status, 'organizationName') ?? this.readString(oauth, 'organizationName')
      )
    }
  }

  private async writeManagedAuth(
    accountId: string,
    managedAuthPath: string,
    captured: CapturedClaudeAuth
  ): Promise<void> {
    await this.writeManagedCredentials(accountId, managedAuthPath, captured.credentialsJson)
    await this.writeManagedOauthAccount(accountId, managedAuthPath, captured.oauthAccount)
    // Why here: the vault now holds a real identity, so Claude Code's first-run
    // wizard has nothing left to ask. Without the flag an interactive launch
    // opens it anyway — which on a headless serve box no one can click through.
    seedVaultOnboardingCompletion(this.assertManagedAuthPath(managedAuthPath, accountId))
  }

  private async writeManagedCredentials(
    accountId: string,
    managedAuthPath: string,
    credentialsJson: string
  ): Promise<void> {
    const trustedPath = this.assertManagedAuthPath(managedAuthPath, accountId)
    // Why: a login capture can pick up a chain another account holds (ORCA-1039); refuse it.
    await assertRefreshChainNotHeldByOtherAccount(
      accountId,
      credentialsJson,
      this.store.getSettings().claudeManagedAccounts,
      async (other) =>
        (await this.readManagedAuthSnapshot(other.id, other.managedAuthPath)).credentialsJson
    )
    if (process.platform === 'darwin') {
      await writeManagedClaudeKeychainCredentials(accountId, credentialsJson)
    } else {
      writeClaudeManagedAuthFile(trustedPath, '.credentials.json', credentialsJson)
    }
  }

  private async writeManagedOauthAccount(
    accountId: string,
    managedAuthPath: string,
    oauthAccount: unknown
  ): Promise<void> {
    const trustedPath = this.assertManagedAuthPath(managedAuthPath, accountId)
    writeClaudeManagedAuthFile(
      trustedPath,
      'oauth-account.json',
      `${JSON.stringify(oauthAccount, null, 2)}\n`
    )
  }

  private async readManagedAuthSnapshot(
    accountId: string,
    managedAuthPath: string
  ): Promise<ManagedClaudeAuthSnapshot> {
    const trustedPath = this.assertManagedAuthPath(managedAuthPath, accountId)
    return {
      credentialsJson:
        process.platform === 'darwin'
          ? await readManagedClaudeKeychainCredentials(accountId)
          : readClaudeManagedAuthFile(trustedPath, '.credentials.json'),
      oauthAccountJson: readClaudeManagedAuthFile(trustedPath, 'oauth-account.json')
    }
  }

  private async restoreManagedCredentialsSnapshot(
    accountId: string,
    managedAuthPath: string,
    snapshot: ManagedClaudeAuthSnapshot
  ): Promise<void> {
    const trustedPath = this.assertManagedAuthPath(managedAuthPath, accountId)
    const credentialsPath = join(trustedPath, '.credentials.json')
    if (process.platform === 'darwin') {
      await (snapshot.credentialsJson !== null
        ? writeManagedClaudeKeychainCredentials(accountId, snapshot.credentialsJson)
        : deleteManagedClaudeKeychainCredentials(accountId))
    } else if (snapshot.credentialsJson !== null) {
      writeClaudeManagedAuthFile(trustedPath, '.credentials.json', snapshot.credentialsJson)
    } else {
      rmSync(credentialsPath, { force: true })
    }
  }

  private async restoreManagedAuthAfterRemoval(
    account: ClaudeManagedAccount,
    snapshot: ManagedClaudeAuthSnapshot
  ): Promise<void> {
    mkdirSync(account.managedAuthPath, { recursive: true })
    writeFileSync(
      join(account.managedAuthPath, '.orca-managed-claude-auth'),
      `${account.id}\n`,
      'utf-8'
    )
    await this.restoreManagedCredentialsSnapshot(account.id, account.managedAuthPath, snapshot)
    this.restoreManagedOauthSnapshot(account.id, account.managedAuthPath, snapshot)
  }

  private restoreManagedOauthSnapshot(
    accountId: string,
    managedAuthPath: string,
    snapshot: ManagedClaudeAuthSnapshot
  ): void {
    const trustedPath = this.assertManagedAuthPath(managedAuthPath, accountId)
    const oauthPath = join(trustedPath, 'oauth-account.json')
    if (snapshot.oauthAccountJson !== null) {
      writeClaudeManagedAuthFile(trustedPath, 'oauth-account.json', snapshot.oauthAccountJson)
    } else {
      rmSync(oauthPath, { force: true })
    }
  }

  private createManagedAuthDir(
    accountId: string,
    target?: ClaudeAccountAddTarget
  ): ManagedClaudeAuthLocation {
    const wslAuth = this.tryCreateWslManagedAuthDir(accountId, target)
    if (wslAuth) {
      return wslAuth
    }

    const managedAuthPath = join(this.getManagedAccountsRoot(), accountId, 'auth')
    mkdirSync(managedAuthPath, { recursive: true })
    writeFileSync(join(managedAuthPath, '.orca-managed-claude-auth'), `${accountId}\n`, 'utf-8')
    return {
      managedAuthPath: this.assertManagedAuthPath(managedAuthPath, accountId),
      managedAuthRuntime: 'host',
      wslDistro: null,
      wslLinuxAuthPath: null
    }
  }

  private tryCreateWslManagedAuthDir(
    accountId: string,
    target?: ClaudeAccountAddTarget
  ): ManagedClaudeAuthLocation | null {
    if (process.platform !== 'win32' || target?.runtime !== 'wsl') {
      return null
    }

    const distroArgs = target.wslDistro?.trim() ? ['-d', target.wslDistro.trim()] : []
    const infoOutput = execFileSync(
      'wsl.exe',
      [...distroArgs, '--', 'bash', '-lc', 'printf "%s\\n%s\\n" "$WSL_DISTRO_NAME" "$HOME"'],
      { encoding: 'utf-8', timeout: 5000 }
    )
    const [rawDistro, rawHome] = infoOutput
      .replaceAll(String.fromCharCode(0), '')
      .split(/\r?\n/)
      .map((line) => line.trim())
    const distro = target.wslDistro?.trim() || rawDistro
    const home = rawHome
    if (!distro || !home?.startsWith('/')) {
      throw new Error('Could not resolve the active WSL home directory for Claude login.')
    }

    const wslLinuxAuthPath = `${home.replace(/\/$/, '')}/.local/share/orca/claude-accounts/${accountId}/auth`
    const markerPath = `${wslLinuxAuthPath}/.orca-managed-claude-auth`
    execFileSync(
      'wsl.exe',
      [
        '-d',
        distro,
        '--',
        'bash',
        '-lc',
        `mkdir -p ${shellQuote(wslLinuxAuthPath)} && printf '%s\\n' ${shellQuote(accountId)} > ${shellQuote(markerPath)}`
      ],
      { encoding: 'utf-8', timeout: 5000 }
    )

    // Why here: this add already reached the distro, where an add that never finished left its dir.
    void this.sweepOrphanWslAuthDirs(distro, accountId)

    const managedAuthPath = toWindowsWslPath(wslLinuxAuthPath, distro)
    return {
      managedAuthPath: this.assertManagedAuthPath(managedAuthPath, accountId),
      managedAuthRuntime: 'wsl',
      wslDistro: distro,
      wslLinuxAuthPath
    }
  }

  private async sweepOrphanWslAuthDirs(distro: string, addingAccountId: string): Promise<void> {
    const registered = this.store.getSettings().claudeManagedAccounts.map((account) => account.id)
    const removed = await sweepOrphanWslClaudeAuthDirs(distro, [...registered, addingAccountId])
    if (removed.length > 0) {
      console.warn(
        `[claude-accounts] Removed ${removed.length} unregistered WSL Claude auth dir(s) in ${distro}: ${removed.join(', ')}`
      )
    }
  }

  private getManagedAccountsRoot(): string {
    const root = getClaudeManagedAccountsRoot()
    mkdirSync(root, { recursive: true })
    return root
  }

  private assertManagedAuthPath(candidatePath: string, expectedAccountId?: string): string {
    const wslInfo = parseWslUncPath(candidatePath)
    if (wslInfo) {
      if (
        !wslInfo.linuxPath.includes('/.local/share/orca/claude-accounts/') ||
        !wslInfo.linuxPath.endsWith('/auth')
      ) {
        throw new Error('Managed WSL Claude auth storage is outside Orca Lab account storage.')
      }
      if (process.platform === 'win32') {
        try {
          const canonicalLinuxPath = execFileSync(
            'wsl.exe',
            [
              '-d',
              wslInfo.distro,
              '--',
              'bash',
              '-lc',
              buildEncodedWslBashCommand(
                [
                  'set -euo pipefail',
                  `candidate=${shellQuote(wslInfo.linuxPath)}`,
                  'managed_root="${HOME%/}/.local/share/orca/claude-accounts"',
                  'candidate_real=$(readlink -f -- "$candidate")',
                  'managed_root_real=$(readlink -f -- "$managed_root")',
                  'test -f "$candidate_real/.orca-managed-claude-auth"',
                  expectedAccountId
                    ? `test "$(cat "$candidate_real/.orca-managed-claude-auth")" = ${shellQuote(expectedAccountId)}`
                    : 'test -n "$(cat "$candidate_real/.orca-managed-claude-auth")"',
                  'case "$candidate_real" in "$managed_root_real"/*/auth) printf "%s\\n" "$candidate_real" ;; *) exit 35 ;; esac'
                ].join('\n')
              )
            ],
            { encoding: 'utf-8', timeout: 5000 }
          ).trim()
          if (!canonicalLinuxPath) {
            throw new Error('Managed Claude auth directory does not exist on disk.')
          }
          return toWindowsWslPath(canonicalLinuxPath, wslInfo.distro)
        } catch (error) {
          throw new Error('Managed WSL Claude auth storage is outside Orca Lab account storage.', {
            cause: error
          })
        }
      }
      if (
        !existsSync(candidatePath) ||
        !existsSync(join(candidatePath, '.orca-managed-claude-auth'))
      ) {
        throw new Error('Managed Claude auth storage is not owned by Orca Lab.')
      }
      return candidatePath
    }

    this.getManagedAccountsRoot()
    const accountId = expectedAccountId ?? this.readManagedAuthAccountIdFromPath(candidatePath)
    if (!accountId || (expectedAccountId && accountId !== expectedAccountId)) {
      throw new Error('Managed Claude auth directory does not exist on disk.')
    }
    const trustedPath = resolveOwnedClaudeManagedAuthPath(accountId, candidatePath, {
      adoptLegacyMarker: true
    })
    if (!trustedPath) {
      throw new Error('Managed Claude auth storage is not owned by Orca Lab.')
    }
    return trustedPath
  }

  private readManagedAuthAccountIdFromPath(candidatePath: string): string | null {
    const rootPath = this.getManagedAccountsRoot()
    const relativePath = relative(resolve(rootPath), resolve(candidatePath))
    const parts = relativePath.split(sep)
    return parts.length === 2 && parts[1] === 'auth' ? parts[0] : null
  }

  private async safeRemoveManagedAuth(
    accountId: string,
    candidatePath: string,
    options?: { strict?: boolean }
  ): Promise<void> {
    try {
      const managedAuthPath = this.assertManagedAuthPath(candidatePath, accountId)
      if (process.platform === 'darwin') {
        // Why: injected launches create a config-dir-scoped credential item;
        // removing only Orca's managed item would leave usable auth orphaned.
        await deleteActiveClaudeKeychainCredentialsStrict(managedAuthPath)
      }
      rmSync(resolve(managedAuthPath, '..'), { recursive: true, force: true })
    } catch (error) {
      console.warn('[claude-accounts] Refusing to remove untrusted managed auth:', error)
      if (options?.strict) {
        throw error
      }
    }
    await deleteManagedClaudeKeychainCredentials(accountId)
  }

  /**
   * Resolves the `claude` binary for a host (non-WSL) spawn, first hydrating PATH
   * from the user's login shell. GUI-launched Orca inherits launchd's minimal
   * PATH, so a user whose `claude` lives outside the static fallback dirs (custom
   * npm prefix, non-standard version manager) would otherwise hit `spawn claude
   * ENOENT`. Returns null when the binary genuinely cannot be found so the caller
   * can surface a clear error instead of an opaque ENOENT. On Windows resolution
   * stays synchronous (no POSIX login shell) and shell:true does the final lookup.
   */
  private async resolveHostClaudeCommand(): Promise<string | null> {
    if (process.platform === 'win32') {
      return resolveClaudeCommand()
    }
    try {
      const hydration = await hydrateShellPath()
      if (hydration.ok) {
        mergePathSegments(hydration.segments)
      }
    } catch {
      // Hydration is best-effort; fall through to whatever PATH we already have.
    }
    return resolveCliCommandOrNull('claude')
  }

  /**
   * Seeds the user's global Claude config (MCP servers + skills) into a managed
   * account's isolated vault so a pinned account inherits the same MCP servers
   * and skills configured globally. Host-only for now (WSL/relay vaults live on a
   * different filesystem — a follow-up). Best-effort: never blocks account
   * creation or launch, and only ever writes through the ownership-checked path.
   */
  seedGlobalConfigIntoVault(
    accountId: string,
    managedAuthPath: string,
    runtime: 'host' | 'wsl',
    selection?: GlobalConfigSyncSelection
  ): void {
    if (runtime !== 'host') {
      return
    }
    try {
      const owned = resolveOwnedClaudeManagedAuthPath(accountId, managedAuthPath)
      if (!owned) {
        return
      }
      const home = homedir()

      const globalMcpServers = collectGlobalMcpServers(home)
      const mcpToSeed =
        globalMcpServers && selection
          ? Object.fromEntries(
              Object.entries(globalMcpServers).filter(([name]) =>
                selection.mcpServerNames.includes(name)
              )
            )
          : globalMcpServers
      if (mcpToSeed && Object.keys(mcpToSeed).length > 0) {
        const existing = readClaudeManagedAuthFile(owned, '.claude.json')
        const merged = mergeMcpServersIntoVaultConfig(existing, mcpToSeed)
        if (merged !== null) {
          writeClaudeManagedAuthFile(owned, '.claude.json', merged)
        }
      }

      // No selection = the account-creation path: inherit all skills live via a
      // whole-dir symlink. With a selection, seed only the chosen skills.
      if (selection) {
        ensureSelectiveVaultSkills(owned, home, selection.skillNames)
      } else {
        ensureVaultSkillsSymlink(owned, home)
      }

      if (selection && selection.hookIds.length > 0) {
        const hooks = collectGlobalHooks(home).filter((hook) => selection.hookIds.includes(hook.id))
        const existingSettings = readClaudeManagedAuthFile(owned, 'settings.json')
        const mergedSettings = mergeHooksIntoVaultSettings(existingSettings, hooks)
        if (mergedSettings !== null) {
          writeClaudeManagedAuthFile(owned, 'settings.json', mergedSettings)
        }
      }
    } catch (error) {
      console.warn('[claude-accounts] Failed to seed global config into vault:', error)
    }
  }

  /**
   * Builds the inventory shown in the pre-sync popup: the global MCP servers,
   * skills, and plugin hooks that could be seeded into managed vaults. Host-only
   * (the seed itself is host-only); reads the running machine's own home.
   */
  buildGlobalConfigSyncInventory(): GlobalConfigSyncInventory {
    const home = homedir()
    return {
      mcpServers: collectGlobalMcpServerEntries(home),
      skills: listGlobalSkillNames(home),
      hooks: collectGlobalHooks(home)
    }
  }

  /**
   * Re-seeds the selected global config into every host managed account's vault.
   * Lets a user propagate a chosen set of global MCP servers, skills, and plugin
   * hooks to accounts that already exist, without re-creating them. When no
   * selection is given (legacy callers) everything is seeded. Returns how many
   * host vaults were processed.
   */
  resyncGlobalConfigIntoManagedVaults(selection?: GlobalConfigSyncSelection): number {
    const accounts = this.store.getSettings().claudeManagedAccounts
    let processed = 0
    for (const account of accounts) {
      const runtime = account.managedAuthRuntime ?? 'host'
      if (runtime !== 'host') {
        continue
      }
      this.seedGlobalConfigIntoVault(account.id, account.managedAuthPath, runtime, selection)
      processed += 1
    }
    if (selection?.writeGlobalHooks) {
      this.writeSelectedHooksToGlobalSettings(selection)
    }
    return processed
  }

  /** Re-seeds the selected global config into a single account's vault. */
  syncGlobalConfigForAccount(accountId: string, selection?: GlobalConfigSyncSelection): void {
    const account = this.requireAccount(accountId)
    this.seedGlobalConfigIntoVault(
      accountId,
      account.managedAuthPath,
      account.managedAuthRuntime ?? 'host',
      selection
    )
    if (selection?.writeGlobalHooks) {
      this.writeSelectedHooksToGlobalSettings(selection)
    }
  }

  /**
   * Writes the selected plugin hooks into the user's global ~/.claude/settings.json
   * so non-pinned (shared ~/.claude) sessions get them too. Merges into the hooks
   * key without disturbing existing (e.g. Orca status) hooks, using the hardened
   * atomic writer with rolling backup since this is the user's real config.
   */
  private writeSelectedHooksToGlobalSettings(selection: GlobalConfigSyncSelection): void {
    if (selection.hookIds.length === 0) {
      return
    }
    try {
      const home = homedir()
      const hooks: PluginHookEntry[] = collectGlobalHooks(home).filter((hook) =>
        selection.hookIds.includes(hook.id)
      )
      if (hooks.length === 0) {
        return
      }
      const configPath = getConfigPath()
      const base = this.readGlobalSettingsObject(configPath)
      if (base === null) {
        return
      }
      const { config, changed } = mergeHooksIntoSettingsObject(base, hooks)
      if (changed) {
        writeHooksJson(configPath, config, { preserveMode: true })
      }
    } catch (error) {
      console.warn('[claude-accounts] Failed to write hooks into global settings:', error)
    }
  }

  /** Parses ~/.claude/settings.json; {} when absent, null when unparseable (never clobber). */
  private readGlobalSettingsObject(configPath: string): Record<string, unknown> | null {
    try {
      if (!existsSync(configPath)) {
        return {}
      }
      const parsed: unknown = JSON.parse(readFileSync(configPath, 'utf-8'))
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null
    } catch {
      return null
    }
  }

  /**
   * Clears the inherited global config (MCP servers + skills link) from one
   * account's vault so the user can configure that account from scratch.
   * Best-effort and ownership-checked; never touches CLI-managed identity keys.
   */
  clearGlobalConfigForAccount(accountId: string): void {
    const account = this.requireAccount(accountId)
    if ((account.managedAuthRuntime ?? 'host') !== 'host') {
      return
    }
    try {
      const owned = resolveOwnedClaudeManagedAuthPath(accountId, account.managedAuthPath)
      if (!owned) {
        return
      }
      const existing = readClaudeManagedAuthFile(owned, '.claude.json')
      const cleared = clearMcpServersFromVaultConfig(existing)
      if (cleared !== null) {
        writeClaudeManagedAuthFile(owned, '.claude.json', cleared)
      }
      removeVaultSkillsSymlink(owned)
    } catch (error) {
      console.warn('[claude-accounts] Failed to clear global config from vault:', error)
    }
  }

  /** Which Claude binary a login runs, so a flag it lacks is learned once per binary. */
  private async claudeLoginCacheKey(configDir: {
    linuxPath: string | null
    wslDistro: string | null
  }): Promise<string> {
    if (configDir.linuxPath && configDir.wslDistro) {
      return `wsl:${configDir.wslDistro}`
    }
    return `host:${(await this.resolveHostClaudeCommand()) ?? 'claude'}`
  }

  private async runClaudeCommand(
    args: string[],
    configDir: { windowsPath: string; linuxPath: string | null; wslDistro: string | null },
    timeoutMs: number,
    options?: { allowFailure?: boolean; signal?: AbortSignal; keepStdinOpen?: boolean }
  ): Promise<string> {
    const isWsl = Boolean(configDir.linuxPath && configDir.wslDistro)
    let hostCommand: string | null = null
    if (!isWsl) {
      hostCommand = await this.resolveHostClaudeCommand()
      if (hostCommand === null) {
        throw new Error(
          'Claude CLI not found. Install the Claude Code CLI or make sure `claude` is on your PATH, then try again.'
        )
      }
    }
    return new Promise((resolvePromise, rejectPromise) => {
      const spawnConfig =
        isWsl && configDir.linuxPath && configDir.wslDistro
          ? {
              command: 'wsl.exe',
              args: [
                '-d',
                configDir.wslDistro,
                '--',
                'bash',
                '-lc',
                `export CLAUDE_CONFIG_DIR=${shellQuote(configDir.linuxPath)}; exec claude ${args.map(shellQuote).join(' ')}`
              ],
              env: process.env,
              shell: false,
              windowsVerbatimArguments: false
            }
          : process.platform === 'win32'
            ? {
                // Why: hostCommand is resolveHostClaudeCommand()'s win32 result
                // (resolveClaudeCommand()); reuse it so the PATH-hydrated resolution
                // and upstream's verbatim-args Windows quoting both apply.
                ...buildWindowsCommandInvocation(hostCommand as string, args),
                env: {
                  ...process.env,
                  CLAUDE_CONFIG_DIR: configDir.windowsPath
                },
                shell: false
              }
            : {
                command: hostCommand as string,
                args,
                env: {
                  ...process.env,
                  CLAUDE_CONFIG_DIR: configDir.windowsPath
                },
                shell: false,
                windowsVerbatimArguments: false
              }
      const child = spawn(spawnConfig.command, spawnConfig.args, {
        // Why: Claude's browser auth can bind its callback lifetime to stdin.
        // Keeping stdin open prevents hidden managed-login runs from tearing down
        // the local callback server before the browser returns.
        stdio: [options?.keepStdinOpen ? 'pipe' : 'ignore', 'pipe', 'pipe'],
        shell: spawnConfig.shell,
        windowsVerbatimArguments: spawnConfig.windowsVerbatimArguments,
        env: spawnConfig.env,
        // Why: Claude auth can leave browser/login descendants alive after denial.
        // A process group lets cancellation terminate the whole POSIX login tree.
        detached: process.platform !== 'win32'
      })
      const stdout = child.stdout
      const stderr = child.stderr
      if (!stdout || !stderr) {
        if (options?.keepStdinOpen) {
          child.stdin?.destroy()
        }
        child.kill()
        rejectPromise(new Error('Claude command failed to open output streams.'))
        return
      }
      const completesOnExit =
        process.platform === 'win32' &&
        configDir.linuxPath === null &&
        configDir.wslDistro === null &&
        args[0] === 'auth' &&
        args[1] === 'login'
      const completionEvent = completesOnExit ? 'exit' : 'close'

      let settled = false
      let output = ''
      const appendOutput = (chunk: Buffer): void => {
        output = `${output}${chunk.toString()}`
        if (output.length > MAX_COMMAND_OUTPUT_CHARS) {
          output = output.slice(-MAX_COMMAND_OUTPUT_CHARS)
        }
        if (CLAUDE_AUTH_DENIED_PATTERN.test(output)) {
          killChild(() =>
            settle(() => rejectPromise(new Error('Claude sign-in was denied. Please try again.')))
          )
        }
      }
      let timeout: ReturnType<typeof setTimeout> | null = null
      const cleanupListeners = (): void => {
        if (timeout) {
          clearTimeout(timeout)
          timeout = null
        }
        stdout.off('data', appendOutput)
        stderr.off('data', appendOutput)
        child.off('error', onError)
        child.off(completionEvent, onDone)
        options?.signal?.removeEventListener('abort', onAbort)
        if (options?.keepStdinOpen) {
          child.stdin?.destroy()
        }
        if (completesOnExit) {
          stdout.destroy()
          stderr.destroy()
        }
      }
      const settle = (callback: () => void): void => {
        if (settled) {
          return
        }
        settled = true
        cleanupListeners()
        callback()
      }
      const timeoutError = new Error('Claude sign-in took too long to finish.')
      const cancelError = new Error('Claude sign-in was cancelled.')
      let terminationPending = false
      const killChild = (afterKill: () => void): void => {
        if (terminationPending || settled) {
          return
        }
        terminationPending = true
        if (process.platform === 'win32' && child.pid) {
          const taskkill = spawn('taskkill.exe', ['/pid', String(child.pid), '/t', '/f'], {
            stdio: 'ignore',
            windowsHide: true
          })
          let taskkillFinished = false
          const finishTaskkill = (succeeded: boolean): void => {
            if (taskkillFinished) {
              return
            }
            taskkillFinished = true
            clearTimeout(taskkillTimeout)
            if (!succeeded) {
              child.kill()
            }
            afterKill()
          }
          const taskkillTimeout = setTimeout(() => {
            taskkill.kill()
            finishTaskkill(false)
          }, WINDOWS_TASKKILL_TIMEOUT_MS)
          taskkill.once('error', () => finishTaskkill(false))
          taskkill.once('close', (code) => finishTaskkill(code === 0))
          return
        }
        if (process.platform !== 'win32' && child.pid) {
          try {
            process.kill(-child.pid)
            afterKill()
            return
          } catch {
            // Fall back to the direct child if the process group is unavailable.
          }
        }
        child.kill()
        afterKill()
      }
      timeout = setTimeout(() => {
        killChild(() => settle(() => rejectPromise(timeoutError)))
      }, timeoutMs)

      const onAbort = (): void => {
        killChild(() => settle(() => rejectPromise(cancelError)))
      }
      const onError = (error: Error): void => {
        if (terminationPending) {
          return
        }
        settle(() => rejectPromise(error))
      }
      const onDone = (code: number | null): void => {
        if (terminationPending) {
          return
        }
        settle(() => {
          if (code === 0 || options?.allowFailure) {
            resolvePromise(output)
            return
          }
          const trimmedOutput = output.trim()
          rejectPromise(
            new Error(
              trimmedOutput
                ? `Claude command failed: ${trimmedOutput}`
                : `Claude command exited with code ${code ?? 'unknown'}.`
            )
          )
        })
      }

      stdout.on('data', appendOutput)
      stderr.on('data', appendOutput)
      child.on('error', onError)
      // Native Windows browsers can inherit these pipes and indefinitely delay close.
      child.on(completionEvent, onDone)

      if (options?.signal?.aborted) {
        onAbort()
      } else {
        options?.signal?.addEventListener('abort', onAbort, { once: true })
      }
    })
  }

  private parseJsonObject(value: string): Record<string, unknown> | null {
    try {
      const parsed = JSON.parse(value) as unknown
      return this.asRecord(parsed)
    } catch {
      return null
    }
  }

  private asRecord(value: unknown): Record<string, unknown> | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return null
    }
    return value as Record<string, unknown>
  }

  private readString(value: Record<string, unknown> | null, key: string): string | null {
    const field = value?.[key]
    return typeof field === 'string' ? field : null
  }

  private normalizeField(value: string | null | undefined): string | null {
    if (!value) {
      return null
    }
    const trimmed = value.trim()
    return trimmed === '' ? null : trimmed
  }

  // Why: model names land verbatim in the universe settings.json env; embedded
  // whitespace or control characters silently break the CLI's model resolution.
  private normalizeModelName(value: string | null | undefined): string | null {
    const normalized = this.normalizeField(value)
    if (normalized === null) {
      return null
    }
    if (normalized.length > 256 || /[\s\p{Cc}]/u.test(normalized)) {
      throw new Error(
        'Model names must be 256 characters or fewer with no whitespace or control characters.'
      )
    }
    return normalized
  }
}
