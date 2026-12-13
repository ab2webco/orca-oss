/* eslint-disable max-lines -- Why: centralizes polling, stale-data handling, account-switch fetch semantics, and renderer push coordination in one place */
import type { BrowserWindow } from 'electron'
import { reportEndedClaudeLogins } from '../claude-accounts/claude-stored-login-end'
import type {
  CodexRateLimitResetResult,
  RateLimitState,
  ProviderRateLimits,
  InactiveAccountUsage,
  RateLimitRuntimeTarget
} from '../../shared/rate-limit-types'
import {
  CLAUDE_USAGE_THROTTLED_ERROR,
  fetchClaudeRateLimits,
  fetchManagedAccountUsage
} from './claude-fetcher'
import type { InactiveClaudeAccountInfo } from './claude-fetcher'
import {
  applyClaudeAccountAuthProbe,
  readClaudeAccountAuthProbe,
  readClaudeAccountAuthProbeFromFailureKind,
  unverifiedClaudeAccountAuthVerdict,
  type ClaudeAccountAuthVerdict,
  type ClaudeLongLivedTokenCheck
} from '../../shared/claude-account-auth-verdict'
import { checkManagedClaudeLongLivedToken } from './claude-long-lived-token-check'
import { isClaudeTokenCheckDue } from './claude-long-lived-token-pick-check'
import { classifyClaudeOAuthUsageError } from './claude-usage-error-classification'
import { resolveManagedClaudeAccountIdFromConfigDir } from '../claude-accounts/managed-config-dir-account'
import { getClaudeManagedAccountsRoot } from '../claude-accounts/managed-auth-path'
import { mapClaudeUsageWindow } from './claude-usage-window'
import { findUnresetExhaustedWindow } from '../../shared/rate-limit-exhausted-window'
import type { ClaudeStatusLineRateLimits } from '../../shared/claude-statusline-rate-limits'
import { consumeCodexRateLimitResetCredit, fetchCodexRateLimits } from './codex-fetcher'
import type { ClaudeRuntimeAuthPreparation } from '../claude-accounts/runtime-auth-service'
import {
  managedAccountLaunchesOnLongLivedToken,
  runManagedClaudeAccountRead
} from '../claude-accounts/run-managed-claude-account-mutation'
import {
  hasLiveClaudePtysUsingAccount,
  hasLiveSharedClaudePtysForAccount
} from '../claude-accounts/live-pty-gate'
import { reconcileLiveClaudePtyGate } from '../claude-accounts/live-claude-pty-gate-reconciliation'
import type { NetworkProxySettings } from '../../shared/network-proxy'
import {
  normalizeClaudeAccountSelectionTarget,
  type ClaudeAccountSelectionTarget,
  type NormalizedClaudeAccountSelectionTarget
} from '../claude-accounts/runtime-selection'
import { fetchGeminiRateLimits } from './gemini-usage-fetcher'
import { fetchKimiRateLimits } from './kimi-fetcher'
import type { KimiHomeResolution } from '../kimi/kimi-runtime-home'
import { fetchGrokRateLimits } from './grok-fetcher'
import { readGrokAuthSession } from './grok-auth'
import { hasMiniMaxSessionCookie } from '../minimax/minimax-cookie-store'
import { fetchMiniMaxRateLimits } from './minimax-fetcher'
import { fetchOpenCodeGoRateLimits } from './opencode-go-usage-fetcher'
import {
  normalizeCodexAccountSelectionTarget,
  type CodexAccountSelectionTarget,
  type NormalizedCodexAccountSelectionTarget
} from '../codex-accounts/runtime-selection'
import { ClaudeOauthRefreshCooldownStore } from './claude-oauth-refresh-cooldown'
import { ClaudeLiveUsageReadingStore, settleTokenAccountUsage } from './claude-token-account-usage'
import type { CodexRateLimitHomeResolution } from '../codex-accounts/runtime-home-service'
import { hasLiveDirectedCodexPtyForAccount } from '../codex/directed-codex-pty-binding'
import { hasCodexPaneOnAccount } from '../codex/codex-pane-account-registry'

export type InactiveCodexAccountInfo = {
  id: string
  resolveHome: () => { kind: 'ready'; managedHomePath: string } | { kind: 'skip' }
}

type CodexHomePathResolver = (target?: CodexAccountSelectionTarget) => CodexRateLimitHomeResolution
type KimiHomeResolver = () => Promise<KimiHomeResolution>
type ClaudeAuthPreparationResolver = (
  target?: ClaudeAccountSelectionTarget
) => Promise<ClaudeRuntimeAuthPreparation>
type ClaudeAccountIdResolver = (target?: ClaudeAccountSelectionTarget) => string | null

type OpenCodeGoRateLimitConfig = {
  sessionCookie: string
  workspaceIdOverride: string
}

type MiniMaxRateLimitConfig = {
  sessionCookie: string
  groupId: string
  models: string
}

// Why (ORCA-1390): the MiniMax cookie is decrypted off the main thread, so the resolver may await it.
type MiniMaxConfigResolver = () => MiniMaxRateLimitConfig | Promise<MiniMaxRateLimitConfig>

type MiniMaxResolvedConfig = {
  config: MiniMaxRateLimitConfig
  error: string | null
}

type GeminiCliOAuthEnabledResolver = () => boolean
type ActiveRateLimitProvider = ProviderRateLimits['provider']
type ActiveProviderState = {
  provider: ActiveRateLimitProvider
  limits: ProviderRateLimits | null
}
type ActiveWindowRefreshPlan =
  | { kind: 'none' }
  | { kind: 'full' }
  | { kind: 'providers'; providers: ActiveRateLimitProvider[] }

// Why: Claude's usage endpoint has a tight budget and quota is only informational; prefer a recent snapshot over polling into 429s.
const DEFAULT_POLL_MS = 15 * 60 * 1000 // 15 minutes
const MIN_POLL_MS = 30 * 1000 // 30 seconds — renderer input should never create a tight loop.
const MAX_POLL_MS = 2_147_483_647 // Max safe setInterval delay before Node clamps back to 1ms.
const MIN_REFETCH_MS = 5 * 60 * 1000 // 5 minutes — debounce resume/manual refresh bursts
const ACTIVE_FAILURE_REFETCH_MS = MIN_POLL_MS
// Why: retrying a persistent failure at the 30s floor hammers endpoints into 429s; back off per failure, capped at the poll cadence.
const MAX_ACTIVE_FAILURE_REFETCH_MS = DEFAULT_POLL_MS
const MAX_ACTIVE_FAILURE_STREAK = 8
// Why: these providers have a dedicated fetch cycle, so an activation retry refreshes just the failing one; others force a full fetchAll.
const INDIVIDUALLY_REFRESHABLE_PROVIDERS: ReadonlySet<ActiveRateLimitProvider> = new Set([
  'claude',
  'codex',
  'grok'
])
const STALE_THRESHOLD_MS = 30 * 60 * 1000 // 30 minutes — after this, stale data is dropped
// Why: usage-endpoint 429 windows can outlast the generic threshold (Retry-After ~1h); quota is informational, so a stale snapshot beats a bare "Limited".
const RATE_LIMITED_STALE_THRESHOLD_MS = 24 * 60 * 60 * 1000
// Why: statusline posts arrive on every turn; skip renderer pushes for identical windows so streaming sessions don't spam state updates.
const LIVE_CLAUDE_INGEST_DEDUPE_MS = 30 * 1000
const INACTIVE_FETCH_DEBOUNCE_MS = 60 * 1000 // 60 seconds — debounce fetch-on-open
// Why: every inactive-account read refreshes that account's OAuth token, so
// re-reading all accounts on each open hammers the token endpoint and earns a
// 429 — which then surfaces as a bogus "invalid credentials" error. A per-account
// freshness window means only accounts nobody has read recently are refetched;
// weekly/session usage moves slowly, so a few minutes old is still accurate.
const INACTIVE_ACCOUNT_USAGE_TTL_MS = 5 * 60 * 1000
// Why: space sequential per-account refreshes so a large roster arrives as a
// trickle instead of a burst the token endpoint rate-limits.
const INACTIVE_FETCH_ACCOUNT_GAP_MS = 750
// Why: an error entry is normally retried immediately (a failure must not be
// cached as good). But a token-endpoint throttle is the one failure where
// retrying makes it worse, so those accounts get an explicit cooldown —
// otherwise every panel open re-hammers exactly the accounts that are 429ing.
const INACTIVE_FETCH_THROTTLE_COOLDOWN_MS = 10 * 60 * 1000
// Why: each inactive Codex probe spawns a real codex process inside that
// account's live credential home; pace them out instead of bursting every
// account the moment the switcher opens.
const INACTIVE_CODEX_PROBE_STAGGER_MS = 2_000
const DEFERRED_STARTUP_ACTIVE_REFRESH_MS = 1000

// Why: inactive account arrays are derived from provider caches on demand in getState()/pushToRenderer().
type InternalRateLimitState = {
  claude: ProviderRateLimits | null
  codex: ProviderRateLimits | null
  gemini: ProviderRateLimits | null
  opencodeGo: ProviderRateLimits | null
  kimi: ProviderRateLimits | null
  antigravity: ProviderRateLimits | null
  minimax: ProviderRateLimits | null
  grok: ProviderRateLimits | null
}

function normalizePollingInterval(ms: number): number {
  if (!Number.isFinite(ms)) {
    return DEFAULT_POLL_MS
  }
  return Math.min(MAX_POLL_MS, Math.max(MIN_POLL_MS, ms))
}

function isSystemDefaultClaudeAuth(
  authPreparation: ClaudeRuntimeAuthPreparation | undefined
): boolean {
  // Why: fetch cycles treat missing Claude auth as system-default; align the PTY gate so refresh can't trigger auth flows.
  if (!authPreparation) {
    return true
  }
  const provenance = authPreparation?.provenance
  return provenance === 'system' || Boolean(provenance?.endsWith(':system'))
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Reusable-as-is check for a cached per-account usage snapshot: recent enough,
 *  and not an error (a failed read must always be retried). */
export function isFreshInactiveUsage(
  cached: Pick<ProviderRateLimits, 'status' | 'updatedAt' | 'error' | 'usageMetadata'> | null,
  now: number,
  ttlMs: number = INACTIVE_ACCOUNT_USAGE_TTL_MS
): boolean {
  if (!cached) {
    return false
  }
  const age = now - cached.updatedAt
  // Why: a clock jump backwards would make `age` negative; treat that as stale
  // rather than pinning the entry as fresh forever.
  if (age < 0) {
    return false
  }
  if (cached.status === 'error') {
    if (cached.error !== CLAUDE_USAGE_THROTTLED_ERROR) {
      return false
    }
    // Why: failures normally retry at once, EXCEPT a token-endpoint throttle —
    // retrying that is what sustains the 429. Hold those off until the server's
    // retry time when known, else for the fixed cooldown.
    const retryAtMs = cached.usageMetadata?.retryAtMs
    if (typeof retryAtMs === 'number') {
      return now < retryAtMs
    }
    return age < INACTIVE_FETCH_THROTTLE_COOLDOWN_MS
  }
  return age < ttlMs
}

/** Usage state shown while an account's token refresh is cooling down: the
 *  account isn't broken — it's rate-limited with a known retry time. */
function makeThrottledClaudeUsageResult(retryAtMs: number): ProviderRateLimits {
  return {
    provider: 'claude',
    session: null,
    weekly: null,
    updatedAt: Date.now(),
    error: CLAUDE_USAGE_THROTTLED_ERROR,
    status: 'error',
    usageMetadata: { failureKind: 'rate-limited', retryAtMs }
  }
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolvePromise) => {
    if (signal?.aborted) {
      resolvePromise()
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolvePromise()
    }, ms)
    function onAbort(): void {
      clearTimeout(timer)
      resolvePromise()
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function normalizeClaudeConfigDir(dir: string | null | undefined): string | null {
  // Why: normalize mixed Windows separators for path attribution; preserve Linux case sensitivity.
  const trimmed = dir?.trim().replace(/\\/g, '/').replace(/\/+$/, '')
  return trimmed || null
}

function delayUnlessAborted(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) {
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    const onAbort = (): void => {
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function isSameUsageWindow(
  a: ProviderRateLimits['session'],
  b: ProviderRateLimits['session']
): boolean {
  if (!a || !b) {
    return a === b
  }
  return a.usedPercent === b.usedPercent && a.resetsAt === b.resetsAt
}

export class RateLimitService {
  private state: InternalRateLimitState = {
    claude: null,
    codex: null,
    gemini: null,
    opencodeGo: null,
    kimi: null,
    antigravity: null,
    minimax: null,
    grok: null
  }
  private grokAuthConfigured = readGrokAuthSession().status === 'ok'
  private pollInterval: number = DEFAULT_POLL_MS
  private timer: ReturnType<typeof setInterval> | null = null
  private deferredStartupRefreshTimer: ReturnType<typeof setTimeout> | null = null
  // Why: throttle repeated focus/show/restore events so one outage doesn't create a tight provider retry loop.
  private lastActiveFailureRetryAtByProvider: Record<ActiveRateLimitProvider, number> = {
    claude: 0,
    codex: 0,
    gemini: 0,
    'opencode-go': 0,
    kimi: 0,
    minimax: 0,
    grok: 0,
    antigravity: 0
  }
  // Why: consecutive failures drive exponential backoff of the fast activation-retry lane; reset on any success/unavailable result.
  private activeFailureStreakByProvider: Record<ActiveRateLimitProvider, number> = {
    claude: 0,
    codex: 0,
    gemini: 0,
    'opencode-go': 0,
    kimi: 0,
    minimax: 0,
    grok: 0,
    antigravity: 0
  }
  private mainWindow: BrowserWindow | null = null
  private detachWindowListeners: (() => void) | null = null
  private isFetching = false
  private fullFetchQueued = false
  private codexOnlyFetchQueued = false
  private claudeOnlyFetchQueued = false
  private grokOnlyFetchQueued = false
  private activeFetchAbortControllers = new Set<AbortController>()
  private fetchIdleResolvers: (() => void)[] = []
  private codexFetchGeneration = 0
  private claudeFetchGeneration = 0
  // Why: statusline ingest must attribute live windows to the selected account without re-running the side-effectful auth sync per post.
  private lastClaudeAuthSnapshot: { configDir: string | null; provenance: string } | null = null
  // Active model the live statusline last reported, kept per config dir so the
  // account switcher can show which model the running session is on.
  private lastLiveClaudeModel: { configDir: string | null; model: string } | null = null
  private opencodeFetchGeneration = 0
  private minimaxFetchGeneration = 0
  private lastOpencodeConfigHash = ''
  private lastMiniMaxConfigHash = ''
  private codexHomePathResolver: CodexHomePathResolver | null = null
  private codexFetchTarget: NormalizedCodexAccountSelectionTarget = {
    runtime: 'host',
    wslDistro: null
  }
  // Why: resolved per cycle — the local-account runtime policy can flip between fetches.
  private kimiHomeResolver: KimiHomeResolver | null = null
  private claudeAuthPreparationResolver: ClaudeAuthPreparationResolver | null = null
  private claudeAccountIdResolver: ClaudeAccountIdResolver | null = null
  private claudeFetchTarget: NormalizedClaudeAccountSelectionTarget = {
    runtime: 'host',
    wslDistro: null
  }
  private openCodeGoConfigResolver: (() => OpenCodeGoRateLimitConfig) | null = null
  private miniMaxConfigResolver: MiniMaxConfigResolver | null = null
  private geminiCliOAuthEnabledResolver: GeminiCliOAuthEnabledResolver | null = null
  private inactiveClaudeAccountsResolver: (() => InactiveClaudeAccountInfo[]) | null = null
  private managedClaudeAccountsResolver: (() => InactiveClaudeAccountInfo[]) | null = null
  private inactiveCodexAccountsResolver: (() => InactiveCodexAccountInfo[]) | null = null
  private networkProxySettingsResolver: (() => NetworkProxySettings) | null = null
  private inactiveClaudeCache = new Map<string, ProviderRateLimits>()
  private inactiveCodexCache = new Map<string, ProviderRateLimits>()
  private inactiveClaudeFetching = new Set<string>()
  private inactiveCodexFetching = new Set<string>()
  private claudeAuthVerdicts = new Map<string, ClaudeAccountAuthVerdict>()
  private claudeAuthChecking = new Set<string>()
  private claudeAuthRejectionRevision = new Map<string, number>()
  private claudeLoginEndsAt = new Map<string, number>()
  private claudeTokenChecks = new Map<string, ClaudeLongLivedTokenCheck>()
  private inactiveCodexFetchInFlight = false
  private lastInactiveClaudeFetchAt = 0
  private inactiveClaudeAccountsGeneration = 0
  private lastInactiveCodexFetchAt = 0
  private inactiveCodexAccountsGeneration = 0
  private stateListeners = new Set<(state: RateLimitState) => void>()
  // Why: a 429 from the OAuth token endpoint means every further refresh attempt
  // keeps the account throttled; this store pauses rotation per account and
  // persists so an app restart doesn't restart the refresh storm.
  private claudeOauthRefreshCooldowns: ClaudeOauthRefreshCooldownStore
  private claudeLiveUsageReadings: ClaudeLiveUsageReadingStore

  constructor(
    options: {
      claudeOauthRefreshCooldowns?: ClaudeOauthRefreshCooldownStore
      claudeLiveUsageReadings?: ClaudeLiveUsageReadingStore
    } = {}
  ) {
    this.claudeOauthRefreshCooldowns =
      options.claudeOauthRefreshCooldowns ?? new ClaudeOauthRefreshCooldownStore()
    this.claudeLiveUsageReadings =
      options.claudeLiveUsageReadings ?? new ClaudeLiveUsageReadingStore()
  }

  onStateChange(listener: (state: RateLimitState) => void): () => void {
    this.stateListeners.add(listener)
    return () => {
      this.stateListeners.delete(listener)
    }
  }

  setCodexHomePathResolver(resolver: CodexHomePathResolver): void {
    this.codexHomePathResolver = resolver
  }

  // Why: `skip` and a `ready` null are different answers — null still means the
  // system-default lane, so it must never stand in for "don't fetch" (#STA-4422).
  private resolveCodexHome(target?: CodexAccountSelectionTarget): {
    skip: boolean
    homePath: string | null
  } {
    const resolution = this.codexHomePathResolver?.(target)
    if (!resolution) {
      return { skip: false, homePath: null }
    }
    return resolution.kind === 'skip'
      ? { skip: true, homePath: null }
      : { skip: false, homePath: resolution.codexHomePath }
  }

  setCodexFetchTarget(target?: CodexAccountSelectionTarget): void {
    this.codexFetchTarget = normalizeCodexAccountSelectionTarget(target)
  }

  setKimiHomeResolver(resolver: KimiHomeResolver): void {
    this.kimiHomeResolver = resolver
  }

  // Why: resolving a WSL home probes wsl.exe, so it must not run before the other
  // providers' fetches are started; chaining keeps the no-resolver path immediate.
  private fetchKimiWithResolvedHome(): Promise<ProviderRateLimits> {
    const pendingHome = this.kimiHomeResolver?.()
    return pendingHome
      ? pendingHome.then((home) => fetchKimiRateLimits({ home }))
      : fetchKimiRateLimits({ home: undefined })
  }

  setClaudeAuthPreparationResolver(resolver: ClaudeAuthPreparationResolver): void {
    this.claudeAuthPreparationResolver = resolver
  }

  setClaudeAccountIdResolver(resolver: ClaudeAccountIdResolver): void {
    this.claudeAccountIdResolver = resolver
  }

  setClaudeFetchTarget(target?: ClaudeAccountSelectionTarget): void {
    this.claudeFetchTarget = normalizeClaudeAccountSelectionTarget(target)
  }

  setOpenCodeGoConfigResolver(resolver: () => OpenCodeGoRateLimitConfig): void {
    this.openCodeGoConfigResolver = resolver
  }

  setMiniMaxConfigResolver(resolver: MiniMaxConfigResolver): void {
    this.miniMaxConfigResolver = resolver
  }

  setGeminiCliOAuthEnabledResolver(resolver: GeminiCliOAuthEnabledResolver): void {
    this.geminiCliOAuthEnabledResolver = resolver
  }

  setNetworkProxySettingsResolver(resolver: () => NetworkProxySettings): void {
    this.networkProxySettingsResolver = resolver
  }

  setManagedClaudeAccountsResolver(resolver: () => InactiveClaudeAccountInfo[]): void {
    this.managedClaudeAccountsResolver = resolver
  }

  setInactiveClaudeAccountsResolver(resolver: () => InactiveClaudeAccountInfo[]): void {
    this.inactiveClaudeAccountsResolver = resolver
    this.inactiveClaudeAccountsGeneration += 1
  }

  setInactiveCodexAccountsResolver(resolver: () => InactiveCodexAccountInfo[]): void {
    this.inactiveCodexAccountsResolver = resolver
    this.inactiveCodexAccountsGeneration += 1
    this.pruneInactiveCodexState()
  }

  attach(mainWindow: BrowserWindow): void {
    this.detachWindowListeners?.()
    this.mainWindow = mainWindow
    const refreshOnResume = (): void => {
      void this.refreshIfWindowActive()
    }
    // Why: attach() can replace windows; remove the previous closed listener too, not only the focus listeners.
    const detachWindowListeners = (): void => {
      mainWindow.removeListener('focus', refreshOnResume)
      mainWindow.removeListener('show', refreshOnResume)
      mainWindow.removeListener('restore', refreshOnResume)
      mainWindow.removeListener('closed', onClosed)
    }
    const onClosed = (): void => {
      detachWindowListeners()
      if (this.detachWindowListeners === detachWindowListeners) {
        this.detachWindowListeners = null
      }
      if (this.mainWindow === mainWindow) {
        this.mainWindow = null
      }
    }
    mainWindow.on('focus', refreshOnResume)
    mainWindow.on('show', refreshOnResume)
    mainWindow.on('restore', refreshOnResume)
    mainWindow.on('closed', onClosed)
    this.detachWindowListeners = detachWindowListeners
  }

  start(options: { fetchImmediately?: boolean } = {}): void {
    if (options.fetchImmediately !== false) {
      void this.fetchAll()
    } else {
      this.scheduleDeferredStartupRefresh()
    }
    this.startTimer()
  }

  stop(): void {
    this.abortActiveFetchCycle()
    this.clearQueuedFetches()
    this.inactiveClaudeFetching.clear()
    this.inactiveCodexFetching.clear()
    this.resolveAndClearFetchIdleWaiters()
    this.stopTimer()
    this.clearDeferredStartupRefresh()
    this.detachWindowListeners?.()
    this.detachWindowListeners = null
    this.mainWindow = null
  }

  getState(): RateLimitState {
    this.pruneInactiveClaudeState()
    this.pruneInactiveCodexState()
    return {
      ...this.state,
      // Why: the cookie lives on the filesystem, not GlobalSettings; surface its presence so the renderer keeps the MiniMax bar across reloads.
      minimaxCookieConfigured: hasMiniMaxSessionCookie(),
      grokAuthConfigured: this.grokAuthConfigured,
      claudeTarget: this.claudeFetchTarget,
      codexTarget: this.codexFetchTarget,
      inactiveClaudeAccounts: this.buildInactiveArray(
        this.inactiveClaudeCache,
        this.inactiveClaudeFetching
      ),
      inactiveCodexAccounts: this.buildInactiveArray(
        this.inactiveCodexCache,
        this.inactiveCodexFetching
      ),
      claudeAccountAuth: this.buildClaudeAuthVerdicts()
    }
  }

  private buildClaudeAuthVerdicts(): ClaudeAccountAuthVerdict[] {
    const roster = this.managedClaudeAccountsResolver?.() ?? null
    if (roster) {
      const known = new Set(roster.map((account) => account.id))
      for (const accountId of Array.from(this.claudeAuthVerdicts.keys())) {
        if (!known.has(accountId)) {
          this.claudeAuthVerdicts.delete(accountId)
        }
      }
      for (const accountId of Array.from(this.claudeLoginEndsAt.keys())) {
        if (!known.has(accountId)) {
          this.claudeLoginEndsAt.delete(accountId)
        }
      }
      for (const accountId of Array.from(this.claudeTokenChecks.keys())) {
        if (!known.has(accountId)) {
          this.claudeTokenChecks.delete(accountId)
        }
      }
    }
    for (const accountId of [
      ...this.claudeAuthChecking,
      ...this.claudeLoginEndsAt.keys(),
      ...this.claudeTokenChecks.keys()
    ]) {
      if (!this.claudeAuthVerdicts.has(accountId)) {
        this.claudeAuthVerdicts.set(accountId, unverifiedClaudeAccountAuthVerdict(accountId))
      }
    }
    return [...this.claudeAuthVerdicts.values()].map((verdict) => {
      const loginEndsAt = this.claudeLoginEndsAt.get(verdict.accountId)
      const token = this.claudeTokenChecks.get(verdict.accountId)
      return {
        ...verdict,
        checking: this.claudeAuthChecking.has(verdict.accountId),
        ...(loginEndsAt !== undefined ? { loginEndsAt } : {}),
        ...(token ? { token } : {})
      }
    })
  }

  private recordClaudeAuthVerdict(
    accountId: string | null,
    fresh: ProviderRateLimits,
    rejectionRevision?: number
  ): void {
    if (
      !accountId ||
      (rejectionRevision !== undefined &&
        rejectionRevision !== (this.claudeAuthRejectionRevision.get(accountId) ?? 0))
    ) {
      return
    }
    this.claudeAuthVerdicts.set(
      accountId,
      applyClaudeAccountAuthProbe(
        this.claudeAuthVerdicts.get(accountId) ?? null,
        accountId,
        readClaudeAccountAuthProbe(fresh, Date.now())
      )
    )
  }

  private recordClaudeAuthVerdictFromError(
    accountId: string,
    error: unknown,
    rejectionRevision?: number
  ): void {
    if (
      rejectionRevision !== undefined &&
      rejectionRevision !== (this.claudeAuthRejectionRevision.get(accountId) ?? 0)
    ) {
      return
    }
    this.claudeAuthVerdicts.set(
      accountId,
      applyClaudeAccountAuthProbe(
        this.claudeAuthVerdicts.get(accountId) ?? null,
        accountId,
        readClaudeAccountAuthProbeFromFailureKind(
          classifyClaudeOAuthUsageError(error).failureKind,
          Date.now()
        )
      )
    )
  }

  async refresh(): Promise<RateLimitState> {
    // Why: this user-directed refresh must bypass the poll throttle, else the click can no-op after wake/focus and feel broken.
    await this.fetchAll({ force: true })
    return this.getState()
  }

  async refreshIfStale(): Promise<RateLimitState> {
    // Why: reconnecting mobile subscribers need fresh backgrounded-desktop data, but replaying a subscription must not queue another forced fetch.
    const plan = this.getActiveWindowRefreshPlan(Date.now())
    await this.runActiveWindowRefreshPlan(plan)
    return this.getState()
  }

  async refreshGrok(): Promise<RateLimitState> {
    await this.fetchGrokOnly({ force: true })
    return this.getState()
  }

  invalidateMiniMaxCredentialState(): void {
    this.minimaxFetchGeneration += 1
    // Why: saving/forgetting the cookie can race an in-flight fetch; clear the visible snapshot before any old-cookie result returns.
    this.updateState({
      ...this.state,
      minimax: this.withFetchingStatus(null, 'minimax')
    })
  }

  async refreshForCodexAccountChange(
    outgoingAccountId?: string | null,
    target?: CodexAccountSelectionTarget
  ): Promise<RateLimitState> {
    const nextTarget = normalizeCodexAccountSelectionTarget(target)
    // Why: weekly-only plans report no session window, so gating on session alone
    // dropped their snapshot and left the switcher's inline bars empty.
    if (
      outgoingAccountId &&
      (this.state.codex?.session || this.state.codex?.weekly) &&
      this.isSameCodexTarget(this.codexFetchTarget, nextTarget)
    ) {
      this.inactiveCodexCache.set(outgoingAccountId, this.state.codex)
    }
    this.codexFetchTarget = nextTarget
    this.codexFetchGeneration += 1
    // Why: a new account/target starts with a clean retry schedule.
    this.activeFailureStreakByProvider.codex = 0
    this.inactiveCodexAccountsGeneration += 1
    this.pruneInactiveCodexState()
    // Why: the switch must NOT reset the inactive-fetch debounce — re-probing
    // every inactive account per switch spawns codex in each credential home
    // and endangers rotating refresh tokens; the switcher shows the cached
    // snapshot (seeded above for the outgoing account) until the debounce ends.
    // Why: clear the old Codex view immediately, else the previous account's limits show under the newly selected identity until the next poll.
    this.updateState({
      ...this.state,
      codex: this.withFetchingStatus(null, 'codex')
    })
    await this.fetchCodexOnly({ force: true })
    return this.getState()
  }

  async refreshCodexForTarget(target?: CodexAccountSelectionTarget): Promise<RateLimitState> {
    const nextTarget = normalizeCodexAccountSelectionTarget(target)
    const targetChanged = !this.isSameCodexTarget(this.codexFetchTarget, nextTarget)
    this.codexFetchTarget = nextTarget
    this.codexFetchGeneration += 1
    this.activeFailureStreakByProvider.codex = 0
    this.updateState({
      ...this.state,
      codex: this.withFetchingStatus(targetChanged ? null : this.state.codex, 'codex')
    })
    await this.fetchCodexOnly({ force: true })
    return this.getState()
  }

  async consumeCodexRateLimitResetCredit(options: {
    idempotencyKey: string
    target: RateLimitRuntimeTarget
    codexHomePath: string | null
  }): Promise<CodexRateLimitResetResult> {
    const codexTarget = normalizeCodexAccountSelectionTarget(options.target)
    const codexHomePath = options.codexHomePath
    const scopedStateBeforeReset = this.getState()
    const missingWslCodexHome = codexHomePath
      ? null
      : this.getMissingWslCodexHomeResult(codexTarget)
    if (missingWslCodexHome) {
      if (this.isSameCodexTarget(this.codexFetchTarget, codexTarget)) {
        await this.fetchCodexOnly({ force: true })
      }
      throw new Error(missingWslCodexHome.error ?? 'Codex home unavailable')
    }
    try {
      const outcome = await consumeCodexRateLimitResetCredit({
        codexHomePath,
        idempotencyKey: options.idempotencyKey
      })
      const state = await this.fetchCodexResetResultState(
        codexTarget,
        codexHomePath,
        scopedStateBeforeReset
      )
      return { outcome, state }
    } catch (error) {
      if (this.isSameCodexTarget(this.codexFetchTarget, codexTarget)) {
        await this.fetchCodexOnly({ force: true })
      }
      throw error
    }
  }

  async refreshForClaudeAccountChange(
    outgoingAccountId?: string | null,
    target?: ClaudeAccountSelectionTarget
  ): Promise<RateLimitState> {
    const nextTarget = normalizeClaudeAccountSelectionTarget(target)
    // Why: snapshot the outgoing account's usage before clearing so the switcher's inline bars can show last-known data immediately.
    // Why session-or-weekly: a weekly-exhausted account can report no session window, and
    // gating on session alone dropped exactly the snapshot the auto-switch needs (as in Codex).
    if (
      outgoingAccountId &&
      (this.state.claude?.session || this.state.claude?.weekly) &&
      this.isSameClaudeTarget(this.claudeFetchTarget, nextTarget)
    ) {
      this.inactiveClaudeCache.set(outgoingAccountId, this.state.claude)
    }
    this.claudeFetchTarget = nextTarget
    this.inactiveClaudeAccountsGeneration += 1
    this.pruneInactiveClaudeState()
    this.claudeFetchGeneration += 1
    // Why: a new account/target starts with a clean retry schedule.
    this.activeFailureStreakByProvider.claude = 0
    // Why: statusline posts from the outgoing account's sessions must not land on the incoming account's bar mid-switch.
    this.lastClaudeAuthSnapshot = null
    this.lastInactiveClaudeFetchAt = 0
    this.updateState({
      ...this.state,
      claude: this.withFetchingStatus(null, 'claude')
    })
    await this.fetchClaudeOnly({ force: true })
    return this.getState()
  }

  async refreshClaudeForTarget(target?: ClaudeAccountSelectionTarget): Promise<RateLimitState> {
    const nextTarget = normalizeClaudeAccountSelectionTarget(target)
    const targetChanged = !this.isSameClaudeTarget(this.claudeFetchTarget, nextTarget)
    this.claudeFetchTarget = nextTarget
    this.claudeFetchGeneration += 1
    this.activeFailureStreakByProvider.claude = 0
    if (targetChanged) {
      // Why: statusline posts from the outgoing target's sessions must not land on the incoming target's bar mid-switch.
      this.lastClaudeAuthSnapshot = null
    }
    this.updateState({
      ...this.state,
      claude: this.withFetchingStatus(targetChanged ? null : this.state.claude, 'claude')
    })
    await this.fetchClaudeOnly({ force: true })
    return this.getState()
  }

  async refreshAfterClaudeLivePtysDrained(): Promise<void> {
    // Why: "Waiting for Claude session" can only recover once no live claude
    // owns the credentials. Refetch on the last PTY exit instead of leaving
    // the stale terminal error up until the failure backoff elapses.
    if (!this.state.claude?.usageMetadata?.deferredByLiveClaudeSession) {
      return
    }
    this.activeFailureStreakByProvider.claude = 0
    await this.fetchClaudeOnly({ force: true })
  }

  async fetchInactiveClaudeAccountsOnOpen(): Promise<void> {
    if (Date.now() - this.lastInactiveClaudeFetchAt < INACTIVE_FETCH_DEBOUNCE_MS) {
      return
    }
    this.pruneInactiveClaudeState()
    if (this.inactiveClaudeFetching.size > 0) {
      return
    }
    const allAccounts = this.inactiveClaudeAccountsResolver?.() ?? []
    // Why: an account inside its token-refresh cooldown must be skipped entirely
    // — fetching it would rotate the throttled token again and keep the 429
    // alive — but its meter should read rate-limited-with-a-retry-time.
    let cooldownStateChanged = false
    for (const account of allAccounts) {
      cooldownStateChanged =
        this.reflectInactiveClaudeRefreshCooldown(account.id) || cooldownStateChanged
    }
    if (cooldownStateChanged) {
      this.pushToRenderer()
    }
    // Why: skip accounts whose usage is still fresh — each refetch costs an
    // OAuth token refresh, and refreshing every account on every open is what
    // triggers the token endpoint's 429.
    const accounts = allAccounts.filter(
      (account) =>
        !this.hasFreshInactiveClaudeUsage(account.id) &&
        !this.claudeOauthRefreshCooldowns.isCoolingDown(account.id)
    )
    if (accounts.length === 0) {
      return
    }
    const fetchGeneration = this.inactiveClaudeAccountsGeneration
    const controller = this.beginFetchCycle()
    const signal = controller.signal

    for (const account of accounts) {
      this.inactiveClaudeFetching.add(account.id)
    }
    this.pushToRenderer()
    let fetchedInThisCycle = 0

    try {
      for (const account of accounts) {
        if (
          signal.aborted ||
          fetchGeneration !== this.inactiveClaudeAccountsGeneration ||
          !this.isCurrentInactiveClaudeAccount(account.id)
        ) {
          this.inactiveClaudeFetching.delete(account.id)
          if (!this.isCurrentInactiveClaudeAccount(account.id)) {
            this.inactiveClaudeCache.delete(account.id)
          }
          this.pushToRenderer()
          continue
        }
        const rejectionRevision = this.claudeAuthRejectionRevision.get(account.id) ?? 0
        try {
          // Why: trickle the per-account refreshes; a burst is what the token
          // endpoint 429s. Skipped before the first fetch so one account is instant.
          if (fetchedInThisCycle > 0) {
            await delay(INACTIVE_FETCH_ACCOUNT_GAP_MS, signal)
            if (signal.aborted) {
              this.inactiveClaudeFetching.delete(account.id)
              this.pushToRenderer()
              continue
            }
          }
          fetchedInThisCycle += 1
          const allowTokenRotation = await this.canRotateClaudeAccountToken(account.id)
          const fresh = await this.withClaudeAccountOperation(account.id, () =>
            fetchManagedAccountUsage(account, {
              allowUsagePanelSupplement: this.shouldAllowClaudeUsagePanelSupplement(),
              // Why: a live CLI holds this account's single-use refresh token; reading a
              // usage percentage must never rotate it out from under that session.
              allowTokenRotation,
              networkProxySettings: this.networkProxySettingsResolver?.(),
              signal
            })
          )
          if (
            signal.aborted ||
            fetchGeneration !== this.inactiveClaudeAccountsGeneration ||
            !this.isCurrentInactiveClaudeAccount(account.id)
          ) {
            this.inactiveClaudeFetching.delete(account.id)
            if (!this.isCurrentInactiveClaudeAccount(account.id)) {
              this.inactiveClaudeCache.delete(account.id)
            }
            this.pushToRenderer()
            continue
          }
          const cached = this.inactiveClaudeCache.get(account.id) ?? null
          this.recordClaudeAuthVerdict(account.id, fresh, rejectionRevision)
          this.inactiveClaudeCache.set(
            account.id,
            this.applyStalePolicy(
              this.settleClaudeTokenAccountUsage(
                account.id,
                this.recordClaudeRefreshThrottle(account.id, fresh)
              ),
              cached
            )
          )
        } catch (error) {
          // Why: per-account try/catch keeps one Keychain/network error from aborting the remaining accounts in the batch.
          if (
            signal.aborted ||
            fetchGeneration !== this.inactiveClaudeAccountsGeneration ||
            !this.isCurrentInactiveClaudeAccount(account.id)
          ) {
            this.inactiveClaudeCache.delete(account.id)
          } else if (!signal.aborted) {
            this.recordClaudeAuthVerdictFromError(account.id, error, rejectionRevision)
            this.settleThrownClaudeTokenAccountUsage(account.id, error)
            // Why: this path used to fail silently, so a per-account usage fetch
            // error (e.g. missing managed credentials, an unrefreshable OAuth
            // token) was invisible — surface it so the worktree usage meter's
            // "Error al actualizar" / "Not yet updated" can be diagnosed.
            console.warn('[claude-rate-limits] inactive account usage fetch failed', {
              accountId: account.id,
              message: error instanceof Error ? error.message : String(error)
            })
          }
        }
        this.inactiveClaudeFetching.delete(account.id)
        this.pushToRenderer()
      }

      if (!signal.aborted && fetchGeneration === this.inactiveClaudeAccountsGeneration) {
        this.lastInactiveClaudeFetchAt = Date.now()
      }
    } finally {
      this.finishFetchCycle(controller)
    }
  }

  async fetchInactiveCodexAccountsOnOpen(): Promise<void> {
    if (Date.now() - this.lastInactiveCodexFetchAt < INACTIVE_FETCH_DEBOUNCE_MS) {
      return
    }
    this.pruneInactiveCodexState()
    if (this.inactiveCodexFetchInFlight) {
      return
    }
    const allCodexAccounts = this.inactiveCodexAccountsResolver?.() ?? []
    // Why: same freshness window as Claude — re-reading every account on each
    // open is wasted work and needless load on the provider.
    const accounts = allCodexAccounts.filter(
      (account) => !this.hasFreshInactiveCodexUsage(account.id)
    )
    if (accounts.length === 0) {
      return
    }
    // Why: account switching can activate a previewed account while its RPC-only fetch is still in flight; ignore stale results.
    const fetchGeneration = this.inactiveCodexAccountsGeneration
    const controller = this.beginFetchCycle()
    const signal = controller.signal
    this.inactiveCodexFetchInFlight = true

    let staggerNextProbe = false
    try {
      for (const account of accounts) {
        if (
          signal.aborted ||
          fetchGeneration !== this.inactiveCodexAccountsGeneration ||
          !this.isCurrentInactiveCodexAccount(account.id)
        ) {
          this.inactiveCodexFetching.delete(account.id)
          if (!this.isCurrentInactiveCodexAccount(account.id)) {
            this.inactiveCodexCache.delete(account.id)
          }
          this.pushToRenderer()
          continue
        }
        if (staggerNextProbe) {
          await delayUnlessAborted(INACTIVE_CODEX_PROBE_STAGGER_MS, signal)
          // Why: the account set can change while the stagger delay runs.
          if (
            signal.aborted ||
            fetchGeneration !== this.inactiveCodexAccountsGeneration ||
            !this.isCurrentInactiveCodexAccount(account.id)
          ) {
            this.inactiveCodexFetching.delete(account.id)
            if (!this.isCurrentInactiveCodexAccount(account.id)) {
              this.inactiveCodexCache.delete(account.id)
            }
            this.pushToRenderer()
            continue
          }
        }
        const home = account.resolveHome()
        // Why skip a live member's home: a cold app-server there can rotate its single-use refresh
        // token under the member, which then asks to log out and sign in again (ORCA-916).
        if (
          home.kind === 'skip' ||
          hasLiveDirectedCodexPtyForAccount(account.id) ||
          hasCodexPaneOnAccount(account.id)
        ) {
          continue
        }
        staggerNextProbe = true
        this.inactiveCodexFetching.add(account.id)
        this.pushToRenderer()
        try {
          // Why: point fetchCodexRateLimits at the managed home directly, avoiding materializing credentials into the shared runtime location.
          // Why: no PTY fallback — the switcher preview shouldn't spawn hidden PTYs per account (can crash ConPTY on Windows); RPC-only is enough.
          const fresh = await fetchCodexRateLimits({
            codexHomePath: home.managedHomePath,
            allowPtyFallback: false,
            signal
          })
          if (
            signal.aborted ||
            fetchGeneration !== this.inactiveCodexAccountsGeneration ||
            !this.isCurrentInactiveCodexAccount(account.id)
          ) {
            this.inactiveCodexFetching.delete(account.id)
            if (!this.isCurrentInactiveCodexAccount(account.id)) {
              this.inactiveCodexCache.delete(account.id)
            }
            this.pushToRenderer()
            continue
          }
          const cached = this.inactiveCodexCache.get(account.id) ?? null
          this.inactiveCodexCache.set(account.id, this.applyStalePolicy(fresh, cached))
        } catch {
          // Why: per-account try/catch prevents one failure from aborting the batch.
          if (
            signal.aborted ||
            fetchGeneration !== this.inactiveCodexAccountsGeneration ||
            !this.isCurrentInactiveCodexAccount(account.id)
          ) {
            this.inactiveCodexCache.delete(account.id)
          }
        }
        this.inactiveCodexFetching.delete(account.id)
        this.pushToRenderer()
      }

      if (!signal.aborted && fetchGeneration === this.inactiveCodexAccountsGeneration) {
        this.lastInactiveCodexFetchAt = Date.now()
      }
    } finally {
      this.inactiveCodexFetchInFlight = false
      this.finishFetchCycle(controller)
    }
  }

  /**
   * Whether this account's single-use refresh token may be rotated to read
   * usage. A gate entry claiming the account is re-checked against the daemon
   * before it is believed: a leftover claim from a session that already died
   * defers rotation forever, so an account whose token expires meanwhile can
   * never be refreshed again (ORCA-224). A session the daemon still hosts keeps
   * its protection — reconciliation releases nothing it cannot see is gone.
   */
  private async canRotateClaudeAccountToken(accountId: string): Promise<boolean> {
    // Why: a vault terminal on a long-lived token never rotates the stored login, so waiting on
    // it left that login to expire and usage stuck on "waiting" forever (ORCA-1593).
    const holdsChain = managedAccountLaunchesOnLongLivedToken(accountId)
      ? hasLiveSharedClaudePtysForAccount
      : hasLiveClaudePtysUsingAccount
    if (!holdsChain(accountId)) {
      return true
    }
    await reconcileLiveClaudePtyGate()
    return !holdsChain(accountId)
  }

  async recheckClaudeAccountAuth(accountId: string): Promise<RateLimitState> {
    const account = (this.managedClaudeAccountsResolver?.() ?? []).find(
      (candidate) => candidate.id === accountId
    )
    if (!account || this.claudeAuthChecking.has(accountId)) {
      return this.getState()
    }
    this.claudeAuthChecking.add(accountId)
    const rejectionRevision = this.claudeAuthRejectionRevision.get(accountId) ?? 0
    this.pushToRenderer()
    // Why only here: a token check is a provider call the user asked for, never a poll.
    const tokenCheck = checkManagedClaudeLongLivedToken(account).catch(() => null)
    try {
      const allowTokenRotation = await this.canRotateClaudeAccountToken(accountId)
      const fresh = await this.withClaudeAccountOperation(accountId, () =>
        fetchManagedAccountUsage(account, {
          allowUsagePanelSupplement: this.shouldAllowClaudeUsagePanelSupplement(),
          allowTokenRotation,
          networkProxySettings: this.networkProxySettingsResolver?.()
        })
      )
      this.recordClaudeAuthVerdict(accountId, fresh, rejectionRevision)
      if (this.isCurrentInactiveClaudeAccount(accountId)) {
        const cached = this.inactiveClaudeCache.get(accountId) ?? null
        this.inactiveClaudeCache.set(
          accountId,
          this.applyStalePolicy(
            this.settleClaudeTokenAccountUsage(
              accountId,
              this.recordClaudeRefreshThrottle(accountId, fresh)
            ),
            cached
          )
        )
      }
    } catch (error) {
      this.recordClaudeAuthVerdictFromError(accountId, error, rejectionRevision)
      if (this.isCurrentInactiveClaudeAccount(accountId)) {
        this.settleThrownClaudeTokenAccountUsage(accountId, error)
      }
    } finally {
      const token = await tokenCheck
      if (token) {
        this.claudeTokenChecks.set(accountId, token)
      } else {
        this.claudeTokenChecks.delete(accountId)
      }
      this.claudeAuthChecking.delete(accountId)
      this.pushToRenderer()
    }
    return this.getState()
  }

  /**
   * Checks the long-lived tokens a member pick may launch on before any use is read (ORCA-1506).
   * Why not a poll: it runs only when a launch or `--refresh` asks, and the models call spends
   * no tokens and rotates nothing.
   */
  async checkClaudeLongLivedTokensForPick(): Promise<void> {
    const now = Date.now()
    const due = (this.managedClaudeAccountsResolver?.() ?? []).filter((account) =>
      isClaudeTokenCheckDue(this.claudeTokenChecks.get(account.id), now)
    )
    const checks = await Promise.all(
      due.map(async (account) => ({
        accountId: account.id,
        token: await checkManagedClaudeLongLivedToken(account).catch(() => null)
      }))
    )
    for (const { accountId, token } of checks) {
      if (token) {
        this.claudeTokenChecks.set(accountId, token)
      } else {
        this.claudeTokenChecks.delete(accountId)
      }
    }
    if (checks.length > 0) {
      this.pushToRenderer()
    }
  }

  recordClaudeCredentialRejection(accountId: string): RateLimitState {
    const managed = (this.managedClaudeAccountsResolver?.() ?? []).some(
      (account) => account.id === accountId
    )
    if (!managed) {
      return this.getState()
    }
    this.claudeAuthRejectionRevision.set(
      accountId,
      (this.claudeAuthRejectionRevision.get(accountId) ?? 0) + 1
    )
    this.claudeAuthVerdicts.set(
      accountId,
      applyClaudeAccountAuthProbe(this.claudeAuthVerdicts.get(accountId) ?? null, accountId, {
        outcome: 'failed',
        at: Date.now(),
        failure: 'credential-rejected'
      })
    )
    this.pushToRenderer()
    return this.getState()
  }

  /**
   * A reissued credential retires every earlier verdict: the recorded failure was
   * about a credential that no longer exists. The revision bump keeps an in-flight
   * pre-reauth fetch from restoring it.
   */
  clearClaudeAccountAuthVerdict(accountId: string): void {
    this.claudeAuthRejectionRevision.set(
      accountId,
      (this.claudeAuthRejectionRevision.get(accountId) ?? 0) + 1
    )
    this.claudeAuthVerdicts.delete(accountId)
    this.claudeLoginEndsAt.delete(accountId)
    this.pushToRenderer()
  }

  /** Offline, no provider call: fails a login the CLI already wiped or that passed its hard end. */
  async reportEndedClaudeLogins(): Promise<void> {
    await reportEndedClaudeLogins({
      accounts: this.managedClaudeAccountsResolver?.() ?? [],
      alreadyFailed: (accountId) => this.claudeAuthVerdicts.get(accountId)?.state === 'failed',
      recordEnded: (accountId) => {
        this.recordClaudeCredentialRejection(accountId)
      },
      recordEndsAt: (accountId, endsAt) => this.recordClaudeLoginEndsAt(accountId, endsAt)
    })
  }

  /** The stored login's hard end (`refreshTokenExpiresAt`), read offline; null when no copy says. */
  recordClaudeLoginEndsAt(accountId: string, endsAt: number | null): void {
    if (endsAt === null) {
      this.claudeLoginEndsAt.delete(accountId)
    } else {
      this.claudeLoginEndsAt.set(accountId, endsAt)
    }
  }

  evictInactiveClaudeCache(accountId: string): void {
    this.inactiveClaudeAccountsGeneration += 1
    this.inactiveClaudeCache.delete(accountId)
    this.inactiveClaudeFetching.delete(accountId)
    this.pushToRenderer()
  }

  private isCurrentInactiveClaudeAccount(accountId: string): boolean {
    return (this.inactiveClaudeAccountsResolver?.() ?? []).some(
      (account) => account.id === accountId
    )
  }

  /** True when this account's usage was read recently enough to reuse as-is.
   *  An error entry is never "fresh" — a failed read must be retried. */
  private hasFreshInactiveClaudeUsage(accountId: string): boolean {
    return isFreshInactiveUsage(this.inactiveClaudeCache.get(accountId) ?? null, Date.now())
  }

  /** Starts/clears the account's token-rotation cooldown from a fetch result and
   *  stamps the retry time onto a throttled one so the UI can show it. */
  private recordClaudeRefreshThrottle(
    accountId: string | null,
    fresh: ProviderRateLimits
  ): ProviderRateLimits {
    if (!accountId) {
      return fresh
    }
    if (fresh.status === 'ok') {
      this.claudeOauthRefreshCooldowns.clear(accountId)
      return fresh
    }
    if (fresh.error !== CLAUDE_USAGE_THROTTLED_ERROR) {
      return fresh
    }
    // Why: the fetcher's retryAtMs carries the server's Retry-After when it sent
    // one; absent that, the store applies its bounded default.
    const retryAtMs = this.claudeOauthRefreshCooldowns.beginCooldown(accountId, {
      retryAtMs: fresh.usageMetadata?.retryAtMs ?? null
    })
    return {
      ...fresh,
      usageMetadata: { ...fresh.usageMetadata, failureKind: 'rate-limited', retryAtMs }
    }
  }

  /** Makes a cooling-down inactive account's cache entry read as
   *  rate-limited-with-a-retry-time. Returns true when the entry changed. */
  private reflectInactiveClaudeRefreshCooldown(accountId: string): boolean {
    const retryAtMs = this.claudeOauthRefreshCooldowns.getRetryAtMs(accountId)
    if (retryAtMs === null) {
      return false
    }
    const cached = this.inactiveClaudeCache.get(accountId) ?? null
    // Fresh OK data (e.g. a live session's statusline feed) outranks the notice.
    if (cached?.status === 'ok' && isFreshInactiveUsage(cached, Date.now())) {
      return false
    }
    if (
      cached?.error === CLAUDE_USAGE_THROTTLED_ERROR &&
      cached.usageMetadata?.retryAtMs === retryAtMs
    ) {
      return false
    }
    this.inactiveClaudeCache.set(
      accountId,
      this.applyStalePolicy(makeThrottledClaudeUsageResult(retryAtMs), cached)
    )
    return true
  }

  /** Retry time of the active account's rotation cooldown, or null when it may
   *  fetch. Null account id means unmanaged auth — nothing Orca rotates. */
  private getActiveClaudeRefreshCooldownRetryAtMs(): number | null {
    const accountId = this.claudeAccountIdResolver?.(this.claudeFetchTarget) ?? null
    if (!accountId) {
      return null
    }
    return this.claudeOauthRefreshCooldowns.getRetryAtMs(accountId)
  }

  /** Claude state to publish while the active account cools down. */
  private withClaudeCooldownState(
    previous: ProviderRateLimits | null,
    retryAtMs: number
  ): ProviderRateLimits | null {
    // Why: a live session's statusline feed is fresher than any OAuth poll and
    // involves no token rotation; leave it untouched.
    if (this.isLiveClaudeUsageFresh(previous)) {
      return previous
    }
    if (
      previous?.error === CLAUDE_USAGE_THROTTLED_ERROR &&
      previous.usageMetadata?.retryAtMs === retryAtMs
    ) {
      return previous
    }
    return this.applyStalePolicy(makeThrottledClaudeUsageResult(retryAtMs), previous)
  }

  private hasFreshInactiveCodexUsage(accountId: string): boolean {
    return isFreshInactiveUsage(this.inactiveCodexCache.get(accountId) ?? null, Date.now())
  }

  private isCurrentInactiveCodexAccount(accountId: string): boolean {
    return (this.inactiveCodexAccountsResolver?.() ?? []).some(
      (account) => account.id === accountId
    )
  }

  private pruneInactiveClaudeState(): void {
    const currentIds = new Set(
      (this.inactiveClaudeAccountsResolver?.() ?? []).map((account) => account.id)
    )
    for (const accountId of this.inactiveClaudeCache.keys()) {
      if (!currentIds.has(accountId)) {
        this.inactiveClaudeCache.delete(accountId)
      }
    }
    for (const accountId of this.inactiveClaudeFetching) {
      if (!currentIds.has(accountId)) {
        this.inactiveClaudeFetching.delete(accountId)
      }
    }
  }

  private pruneInactiveCodexState(): void {
    const currentIds = new Set(
      (this.inactiveCodexAccountsResolver?.() ?? []).map((account) => account.id)
    )
    for (const accountId of this.inactiveCodexCache.keys()) {
      if (!currentIds.has(accountId)) {
        this.inactiveCodexCache.delete(accountId)
      }
    }
    for (const accountId of this.inactiveCodexFetching) {
      if (!currentIds.has(accountId)) {
        this.inactiveCodexFetching.delete(accountId)
      }
    }
  }

  evictInactiveCodexCache(accountId: string): void {
    // Why: clear only this account, not the generation — bumping it would discard sibling fetches still in flight and their fresh results.
    this.inactiveCodexCache.delete(accountId)
    this.inactiveCodexFetching.delete(accountId)
    this.pushToRenderer()
  }

  setPollingInterval(ms: number): void {
    this.pollInterval = normalizePollingInterval(ms)
    if (this.timer) {
      this.stopTimer()
      this.startTimer()
    }
  }

  // ---------------------------------------------------------------------------
  // Internal
  // ---------------------------------------------------------------------------

  private startTimer(): void {
    this.stopTimer()
    this.timer = setInterval(() => {
      if (!this.shouldBackgroundPoll()) {
        return
      }
      void this.fetchAll()
    }, this.pollInterval)
  }

  private stopTimer(): void {
    if (this.timer) {
      clearInterval(this.timer)
      this.timer = null
    }
  }

  private scheduleDeferredStartupRefresh(): void {
    this.clearDeferredStartupRefresh()
    this.deferredStartupRefreshTimer = setTimeout(() => {
      this.deferredStartupRefreshTimer = null
      void this.refreshIfWindowActive()
    }, DEFERRED_STARTUP_ACTIVE_REFRESH_MS)
  }

  private clearDeferredStartupRefresh(): void {
    if (this.deferredStartupRefreshTimer) {
      clearTimeout(this.deferredStartupRefreshTimer)
      this.deferredStartupRefreshTimer = null
    }
  }

  private shouldBackgroundPoll(): boolean {
    if (!this.mainWindow || this.mainWindow.isDestroyed()) {
      return false
    }
    // Why: these fetches only power in-app UI; skip polling when hidden/minimized/unfocused to save CLI/API budget (refresh on activate).
    if (!this.mainWindow.isVisible() || this.mainWindow.isMinimized()) {
      return false
    }
    return this.mainWindow.isFocused()
  }

  private getActiveProviderState(): ActiveProviderState[] {
    // Why: key by provider so a new provider is compile-forced an entry — a missing one silently never recovers from a startup error.
    const byProvider: Record<ActiveRateLimitProvider, ProviderRateLimits | null> = {
      claude: this.state.claude,
      codex: this.state.codex,
      gemini: this.state.gemini,
      'opencode-go': this.state.opencodeGo,
      kimi: this.state.kimi,
      minimax: this.state.minimax,
      grok: this.state.grok,
      antigravity: this.state.antigravity
    }
    return Object.entries(byProvider).map(([provider, limits]) => ({
      provider: provider as ActiveRateLimitProvider,
      limits
    }))
  }

  private getActiveWindowRefreshPlan(now: number): ActiveWindowRefreshPlan {
    const retryableFailures: ActiveRateLimitProvider[] = []
    for (const { provider, limits } of this.getActiveProviderState()) {
      if (!limits || limits.status === 'idle' || limits.status === 'fetching') {
        return { kind: 'full' }
      }
      if (limits.status === 'ok' || limits.status === 'unavailable') {
        if (now - limits.updatedAt >= MIN_REFETCH_MS) {
          return { kind: 'full' }
        }
        continue
      }
      // Why: a failed startup read is not fresh data; keep it eligible for activation recovery, throttled per provider.
      if (limits.status === 'error') {
        // Why: the server told us when to come back (Retry-After); retrying earlier burns the endpoint's budget and keeps the 429 alive.
        if (this.isRetryAfterActive(limits)) {
          continue
        }
        const lastRetryAt = this.lastActiveFailureRetryAtByProvider[provider]
        const throttleMs = INDIVIDUALLY_REFRESHABLE_PROVIDERS.has(provider)
          ? Math.min(
              ACTIVE_FAILURE_REFETCH_MS *
                2 ** Math.max(0, this.activeFailureStreakByProvider[provider] - 1),
              MAX_ACTIVE_FAILURE_REFETCH_MS
            )
          : MIN_REFETCH_MS
        if (now - lastRetryAt >= throttleMs) {
          retryableFailures.push(provider)
        }
      }
    }

    if (retryableFailures.length === 0) {
      return { kind: 'none' }
    }
    return { kind: 'providers', providers: retryableFailures }
  }

  private async runActiveWindowRefreshPlan(plan: ActiveWindowRefreshPlan): Promise<void> {
    if (plan.kind === 'none') {
      return
    }
    if (plan.kind === 'full') {
      // Why: a full fetch retries failing providers too; restart their retry clocks so the individual failure lane doesn't fire ahead of backoff.
      // Why: gated on !isFetching — the fetchAll below no-ops mid-flight, so don't consume the retry throttle for free.
      if (!this.isFetching) {
        const now = Date.now()
        for (const { provider, limits } of this.getActiveProviderState()) {
          if (limits?.status === 'error') {
            this.lastActiveFailureRetryAtByProvider[provider] = now
          }
        }
      }
      await this.fetchAll()
      return
    }

    // Why: an in-flight fetch will refresh these; skip without consuming the per-provider retry throttle so the next activation retries.
    if (this.isFetching) {
      return
    }

    const now = Date.now()
    for (const provider of plan.providers) {
      this.lastActiveFailureRetryAtByProvider[provider] = now
    }

    const canRefreshIndividually = plan.providers.every((provider) =>
      INDIVIDUALLY_REFRESHABLE_PROVIDERS.has(provider)
    )
    if (!canRefreshIndividually) {
      await this.fetchAll()
      return
    }

    // Why: recover partial failures of dedicated-fetch providers without re-reading healthy providers still inside their debounce.
    if (plan.providers.includes('claude')) {
      await this.fetchClaudeOnly()
    }
    if (plan.providers.includes('codex')) {
      await this.fetchCodexOnly()
    }
    if (plan.providers.includes('grok')) {
      await this.fetchGrokOnly()
    }
  }

  private async refreshIfWindowActive(): Promise<void> {
    if (!this.shouldBackgroundPoll()) {
      return
    }
    const plan = this.getActiveWindowRefreshPlan(Date.now())
    await this.runActiveWindowRefreshPlan(plan)
  }

  private async fetchAll(options?: { force?: boolean }): Promise<void> {
    if (this.isFetching) {
      if (options?.force) {
        this.fullFetchQueued = true
        return this.waitForFetchIdle()
      }
      return
    }
    this.isFetching = true

    try {
      let shouldContinue = true
      // Why: only user-directed (force) fetches may bypass a provider's Retry-After gate; queued reruns inherit force because only forced calls queue them.
      let cycleForce = options?.force ?? false
      while (shouldContinue) {
        const signal = await this.runWithFetchAbortSignal((fetchSignal) =>
          this.runFetchAllCycle(fetchSignal, { force: cycleForce })
        )
        shouldContinue = false
        cycleForce = true
        if (signal.aborted) {
          break
        }
        if (this.fullFetchQueued) {
          this.fullFetchQueued = false
          shouldContinue = true
          continue
        }
        if (this.codexOnlyFetchQueued) {
          this.codexOnlyFetchQueued = false
          const codexSignal = await this.runWithFetchAbortSignal((fetchSignal) =>
            this.runFetchCodexOnlyCycle(fetchSignal)
          )
          if (codexSignal.aborted) {
            break
          }
        }
        if (this.claudeOnlyFetchQueued) {
          this.claudeOnlyFetchQueued = false
          const claudeSignal = await this.runWithFetchAbortSignal((fetchSignal) =>
            this.runFetchClaudeOnlyCycle(fetchSignal, { force: true })
          )
          if (claudeSignal.aborted) {
            break
          }
        }
        if (this.grokOnlyFetchQueued) {
          this.grokOnlyFetchQueued = false
          const grokSignal = await this.runWithFetchAbortSignal((fetchSignal) =>
            this.runFetchGrokOnlyCycle(fetchSignal)
          )
          if (grokSignal.aborted) {
            break
          }
        }
      }
    } finally {
      this.isFetching = false
      this.resolveFetchIdleWaiters()
    }
  }

  private async fetchCodexOnly(options?: { force?: boolean }): Promise<void> {
    if (this.isFetching) {
      if (options?.force) {
        this.codexOnlyFetchQueued = true
        return this.waitForFetchIdle()
      }
      return
    }
    this.isFetching = true

    try {
      let shouldContinue = true
      while (shouldContinue) {
        const signal = await this.runWithFetchAbortSignal((fetchSignal) =>
          this.runFetchCodexOnlyCycle(fetchSignal)
        )
        shouldContinue = false
        if (signal.aborted) {
          break
        }
        if (this.fullFetchQueued) {
          this.fullFetchQueued = false
          const fullSignal = await this.runWithFetchAbortSignal((fetchSignal) =>
            this.runFetchAllCycle(fetchSignal, { force: true })
          )
          if (fullSignal.aborted) {
            break
          }
          continue
        }
        if (this.codexOnlyFetchQueued) {
          this.codexOnlyFetchQueued = false
          shouldContinue = true
        }
        if (this.claudeOnlyFetchQueued) {
          this.claudeOnlyFetchQueued = false
          const claudeSignal = await this.runWithFetchAbortSignal((fetchSignal) =>
            this.runFetchClaudeOnlyCycle(fetchSignal, { force: true })
          )
          if (claudeSignal.aborted) {
            break
          }
        }
        if (this.grokOnlyFetchQueued) {
          this.grokOnlyFetchQueued = false
          const grokSignal = await this.runWithFetchAbortSignal((fetchSignal) =>
            this.runFetchGrokOnlyCycle(fetchSignal)
          )
          if (grokSignal.aborted) {
            break
          }
        }
      }
    } finally {
      this.isFetching = false
      this.resolveFetchIdleWaiters()
    }
  }

  private async fetchClaudeOnly(options?: { force?: boolean }): Promise<void> {
    if (this.isFetching) {
      if (options?.force) {
        this.claudeOnlyFetchQueued = true
        return this.waitForFetchIdle()
      }
      return
    }
    this.isFetching = true

    try {
      let shouldContinue = true
      // Why: only user-directed (force) fetches may bypass a provider's Retry-After gate; queued reruns inherit force because only forced calls queue them.
      let cycleForce = options?.force ?? false
      while (shouldContinue) {
        const signal = await this.runWithFetchAbortSignal((fetchSignal) =>
          this.runFetchClaudeOnlyCycle(fetchSignal, { force: cycleForce })
        )
        shouldContinue = false
        cycleForce = true
        if (signal.aborted) {
          break
        }
        if (this.fullFetchQueued) {
          this.fullFetchQueued = false
          const fullSignal = await this.runWithFetchAbortSignal((fetchSignal) =>
            this.runFetchAllCycle(fetchSignal, { force: true })
          )
          if (fullSignal.aborted) {
            break
          }
          continue
        }
        if (this.claudeOnlyFetchQueued) {
          this.claudeOnlyFetchQueued = false
          shouldContinue = true
        }
        if (this.codexOnlyFetchQueued) {
          this.codexOnlyFetchQueued = false
          const codexSignal = await this.runWithFetchAbortSignal((fetchSignal) =>
            this.runFetchCodexOnlyCycle(fetchSignal)
          )
          if (codexSignal.aborted) {
            break
          }
        }
        if (this.grokOnlyFetchQueued) {
          this.grokOnlyFetchQueued = false
          const grokSignal = await this.runWithFetchAbortSignal((fetchSignal) =>
            this.runFetchGrokOnlyCycle(fetchSignal)
          )
          if (grokSignal.aborted) {
            break
          }
        }
      }
    } finally {
      this.isFetching = false
      this.resolveFetchIdleWaiters()
    }
  }

  private async fetchGrokOnly(options?: { force?: boolean }): Promise<void> {
    if (this.isFetching) {
      if (options?.force) {
        this.grokOnlyFetchQueued = true
        return this.waitForFetchIdle()
      }
      return
    }
    this.isFetching = true

    try {
      let shouldContinue = true
      while (shouldContinue) {
        const signal = await this.runWithFetchAbortSignal((fetchSignal) =>
          this.runFetchGrokOnlyCycle(fetchSignal)
        )
        shouldContinue = false
        if (signal.aborted) {
          break
        }
        if (this.fullFetchQueued) {
          this.fullFetchQueued = false
          const fullSignal = await this.runWithFetchAbortSignal((fetchSignal) =>
            this.runFetchAllCycle(fetchSignal, { force: true })
          )
          if (fullSignal.aborted) {
            break
          }
          continue
        }
        if (this.grokOnlyFetchQueued) {
          this.grokOnlyFetchQueued = false
          shouldContinue = true
        }
        if (this.codexOnlyFetchQueued) {
          this.codexOnlyFetchQueued = false
          const codexSignal = await this.runWithFetchAbortSignal((fetchSignal) =>
            this.runFetchCodexOnlyCycle(fetchSignal)
          )
          if (codexSignal.aborted) {
            break
          }
        }
        if (this.claudeOnlyFetchQueued) {
          this.claudeOnlyFetchQueued = false
          const claudeSignal = await this.runWithFetchAbortSignal((fetchSignal) =>
            this.runFetchClaudeOnlyCycle(fetchSignal, { force: true })
          )
          if (claudeSignal.aborted) {
            break
          }
        }
      }
    } finally {
      this.isFetching = false
      this.resolveFetchIdleWaiters()
    }
  }

  private waitForFetchIdle(): Promise<void> {
    if (
      !this.isFetching &&
      !this.fullFetchQueued &&
      !this.codexOnlyFetchQueued &&
      !this.claudeOnlyFetchQueued &&
      !this.grokOnlyFetchQueued
    ) {
      return Promise.resolve()
    }
    // Why: explicit-refresh callers must await the queued follow-up cycle when a poll is in flight, else the UI stops spinning early.
    return new Promise((resolve) => {
      this.fetchIdleResolvers.push(resolve)
    })
  }

  private resolveFetchIdleWaiters(): void {
    if (
      this.isFetching ||
      this.fullFetchQueued ||
      this.codexOnlyFetchQueued ||
      this.claudeOnlyFetchQueued ||
      this.grokOnlyFetchQueued
    ) {
      return
    }
    const resolvers = this.fetchIdleResolvers
    this.fetchIdleResolvers = []
    for (const resolve of resolvers) {
      resolve()
    }
  }

  private beginFetchCycle(): AbortController {
    const controller = new AbortController()
    this.activeFetchAbortControllers.add(controller)
    return controller
  }

  private finishFetchCycle(controller: AbortController): void {
    this.activeFetchAbortControllers.delete(controller)
  }

  private async runWithFetchAbortSignal(
    fn: (signal: AbortSignal) => Promise<void>
  ): Promise<AbortSignal> {
    const controller = this.beginFetchCycle()
    try {
      await fn(controller.signal)
      return controller.signal
    } finally {
      this.finishFetchCycle(controller)
    }
  }

  private abortActiveFetchCycle(): void {
    for (const controller of this.activeFetchAbortControllers) {
      controller.abort()
    }
    this.activeFetchAbortControllers.clear()
  }

  private clearQueuedFetches(): void {
    this.fullFetchQueued = false
    this.codexOnlyFetchQueued = false
    this.claudeOnlyFetchQueued = false
    this.grokOnlyFetchQueued = false
  }

  private resolveAndClearFetchIdleWaiters(): void {
    const resolvers = this.fetchIdleResolvers
    this.fetchIdleResolvers = []
    for (const resolve of resolvers) {
      resolve()
    }
  }

  private isSameCodexTarget(
    left: NormalizedCodexAccountSelectionTarget,
    right: NormalizedCodexAccountSelectionTarget
  ): boolean {
    return left.runtime === right.runtime && left.wslDistro === right.wslDistro
  }

  private isSameClaudeTarget(
    left: NormalizedClaudeAccountSelectionTarget,
    right: NormalizedClaudeAccountSelectionTarget
  ): boolean {
    return left.runtime === right.runtime && left.wslDistro === right.wslDistro
  }

  private getCodexProvenance(
    target: NormalizedCodexAccountSelectionTarget,
    codexHomePath: string | null
  ): string {
    const targetKey = target.runtime === 'wsl' ? `wsl:${target.wslDistro ?? '__default__'}` : 'host'
    return codexHomePath ? `${targetKey}:managed:${codexHomePath}` : `${targetKey}:system`
  }

  private getMissingWslCodexHomeResult(
    target: NormalizedCodexAccountSelectionTarget
  ): ProviderRateLimits | null {
    if (target.runtime !== 'wsl') {
      return null
    }
    return {
      provider: 'codex',
      session: null,
      weekly: null,
      updatedAt: Date.now(),
      error: `WSL Codex home unavailable for ${target.wslDistro ?? 'default distro'}`,
      status: 'error'
    }
  }

  private async fetchCodexResetResultState(
    target: NormalizedCodexAccountSelectionTarget,
    codexHomePath: string | null,
    stateBeforeReset: RateLimitState
  ): Promise<RateLimitState> {
    const controller = this.beginFetchCycle()
    let fresh: ProviderRateLimits
    try {
      fresh = await fetchCodexRateLimits({
        codexHomePath,
        allowPtyFallback: this.shouldAllowCodexPtyFallback(),
        signal: controller.signal
      })
    } catch (error) {
      fresh = {
        provider: 'codex',
        session: null,
        weekly: null,
        updatedAt: Date.now(),
        error: toErrorMessage(error),
        status: 'error'
      }
    } finally {
      this.finishFetchCycle(controller)
    }

    const scopedCodex = this.applyStalePolicy(fresh, stateBeforeReset.codex)
    const currentCodexHome = this.resolveCodexHome(target)
    // Why: a skip has no provenance to compare, so treat it as no longer active
    // rather than publishing this result against the system-default lane.
    const stillActive =
      !currentCodexHome.skip &&
      this.isSameCodexTarget(this.codexFetchTarget, target) &&
      this.getCodexProvenance(target, currentCodexHome.homePath) ===
        this.getCodexProvenance(target, codexHomePath)
    if (stillActive) {
      // Why: this post-redemption read is newer than every Codex fetch that
      // started before it, so invalidate those results before publishing it.
      this.codexFetchGeneration += 1
      this.trackActiveFailureStreak('codex', fresh)
      this.updateState({
        ...this.state,
        codex: this.applyStalePolicy(fresh, this.state.codex)
      })
    }

    // Why: the caller must receive the redeemed target even if the global UI
    // switched targets while the provider mutation was in flight.
    return { ...stateBeforeReset, codex: scopedCodex, codexTarget: target }
  }

  private shouldAllowCodexPtyFallback(): boolean {
    // Why: hidden PTY fallback can crash inside ConPTY on Windows; prefer RPC-only degradation there for background quota refresh.
    return process.platform !== 'win32'
  }

  private shouldAllowClaudePtyFallback(
    authPreparation: ClaudeRuntimeAuthPreparation | undefined
  ): boolean {
    // Why: Windows hidden PTY support is less reliable than host/WSL shells.
    if (process.platform === 'win32') {
      return false
    }
    // Why: a fallback CLI on a live-pinned account's config dir would rotate the
    // single-use refresh token out from under that running session.
    if (authPreparation?.managedRefreshDeferredByLivePty) {
      return false
    }
    // Why: system-default Claude isn't Orca-managed; refresh may read existing OAuth but must not launch Claude and trigger auth/browser flows.
    return !isSystemDefaultClaudeAuth(authPreparation)
  }

  private shouldAllowClaudeUsagePanelSupplement(): boolean {
    // Why: keep this supplement off on Windows where hidden PTYs are still less reliable.
    return process.platform !== 'win32'
  }

  private async resolveMiniMaxConfig(): Promise<MiniMaxResolvedConfig> {
    try {
      return {
        config: (await this.miniMaxConfigResolver?.()) ?? {
          sessionCookie: '',
          groupId: '',
          models: 'general'
        },
        error: null
      }
    } catch (error) {
      // Why: one unreadable cookie must not abort every provider's refresh; surface it as MiniMax-only state instead.
      return {
        config: {
          sessionCookie: '',
          groupId: '',
          models: 'general'
        },
        error: toErrorMessage(error)
      }
    }
  }

  private getMiniMaxCredentialError(message: string): ProviderRateLimits {
    return {
      provider: 'minimax',
      session: null,
      weekly: null,
      updatedAt: Date.now(),
      error: message,
      status: 'error',
      usageMetadata: { failureKind: 'keychain-unavailable', source: 'web' }
    }
  }

  // Why: hitting a usage endpoint before its Retry-After expires burns the budget for nothing and keeps the 429 window alive.
  private isRetryAfterActive(limits: ProviderRateLimits | null): boolean {
    return Boolean(
      limits?.status === 'error' &&
      limits.usageMetadata?.retryAtMs &&
      limits.usageMetadata.retryAtMs > Date.now()
    )
  }

  // Why: a live Claude session already streams fresh usage windows; spending the OAuth usage endpoint's tight budget on the same data invites 429s.
  private isLiveClaudeUsageFresh(limits: ProviderRateLimits | null): boolean {
    return Boolean(
      limits?.status === 'ok' &&
      limits.usageMetadata?.source === 'live-session' &&
      Date.now() - limits.updatedAt < MIN_REFETCH_MS
    )
  }

  private shouldSkipAutomatedClaudeFetch(limits: ProviderRateLimits | null): boolean {
    return this.isRetryAfterActive(limits) || this.isLiveClaudeUsageFresh(limits)
  }

  private resolveClaudeFetchApply(
    fresh: ProviderRateLimits,
    previous: ProviderRateLimits | null,
    accountId: string | null
  ): ProviderRateLimits {
    // Why: a live statusline post can land while an OAuth cycle is in flight; a failed fetch must not
    // roll the bar back to the pre-cycle snapshot or flip the just-refreshed live data to error.
    const current = this.state.claude
    if (fresh.status !== 'ok' && current && this.isLiveClaudeUsageFresh(current)) {
      return current
    }
    return this.applyStalePolicy(this.settleClaudeTokenAccountUsage(accountId, fresh), previous)
  }

  private settleClaudeTokenAccountUsage(
    accountId: string | null,
    fresh: ProviderRateLimits
  ): ProviderRateLimits {
    if (!accountId || !managedAccountLaunchesOnLongLivedToken(accountId)) {
      return fresh
    }
    return settleTokenAccountUsage(fresh, this.claudeLiveUsageReadings.get(accountId))
  }

  /** A thrown read left a token account with no entry at all, which drew no bars (ORCA-1713). */
  private settleThrownClaudeTokenAccountUsage(accountId: string, error: unknown): void {
    const thrown: ProviderRateLimits = {
      provider: 'claude',
      session: null,
      weekly: null,
      updatedAt: Date.now(),
      error: error instanceof Error ? error.message : String(error),
      status: 'error'
    }
    const settled = this.settleClaudeTokenAccountUsage(accountId, thrown)
    if (settled !== thrown) {
      const cached = this.inactiveClaudeCache.get(accountId) ?? null
      this.inactiveClaudeCache.set(accountId, this.applyStalePolicy(settled, cached))
    }
  }

  private rememberClaudeAuthSnapshot(
    authPreparation: ClaudeRuntimeAuthPreparation | undefined,
    claudeGeneration: number,
    claudeTarget: NormalizedClaudeAccountSelectionTarget
  ): void {
    // Why: an account switch during the resolver await already cleared the snapshot; restoring the outgoing account's configDir here would cross-attribute its live posts to the new bar.
    if (
      claudeGeneration !== this.claudeFetchGeneration ||
      !this.isSameClaudeTarget(claudeTarget, this.claudeFetchTarget)
    ) {
      return
    }
    this.lastClaudeAuthSnapshot = {
      configDir: normalizeClaudeConfigDir(authPreparation?.envPatch.CLAUDE_CONFIG_DIR),
      provenance: authPreparation?.provenance ?? 'system'
    }
  }

  /** Live usage windows forwarded from a Claude session's statusLine command. */
  /**
   * Files a live usage post that came from a managed account other than the
   * globally active one — i.e. a worktree-pinned session. Writes into the same
   * per-account cache the worktree meters read, so a pinned account reports real
   * usage without an OAuth token refresh (no live-PTY gate, no 429).
   */
  private ingestLiveClaudeUsageForOtherAccount(
    event: ClaudeStatusLineRateLimits,
    options: { inactiveOnly?: boolean } = {}
  ): void {
    // Why: the managed root comes from Electron's userData, which is absent in
    // unit tests and before app-ready; without it a dir cannot be attributed, so
    // fall back to the previous drop behavior rather than guessing an account.
    let managedRoot: string | null = null
    try {
      managedRoot = normalizeClaudeConfigDir(getClaudeManagedAccountsRoot())
    } catch {
      managedRoot = null
    }
    const accountId = resolveManagedClaudeAccountIdFromConfigDir(
      normalizeClaudeConfigDir(event.configDir),
      managedRoot
    )
    if (!accountId || (options.inactiveOnly && !this.isCurrentInactiveClaudeAccount(accountId))) {
      // Not a managed account dir (e.g. the shared ~/.claude of another runtime), or the selected
      // account while no fetch has captured where its posts belong.
      console.debug('[rate-limits] dropped live Claude usage: unattributable configDir', {
        eventConfigDir: event.configDir
      })
      return
    }
    const session = mapClaudeUsageWindow(event.fiveHour ?? undefined, 300)
    const weekly = mapClaudeUsageWindow(event.sevenDay ?? undefined, 10080)
    if (!session && !weekly) {
      return
    }
    this.claudeLiveUsageReadings.record(accountId, { session, weekly, updatedAt: Date.now() })
    const previous = this.inactiveClaudeCache.get(accountId) ?? null
    this.inactiveClaudeCache.set(accountId, {
      provider: 'claude',
      // Why: a payload can carry a single window; an absent one means "no
      // update", not "cleared" — keep the other bar populated.
      session: session ?? previous?.session ?? null,
      weekly: weekly ?? previous?.weekly ?? null,
      updatedAt: Date.now(),
      error: null,
      status: 'ok',
      usageMetadata: { source: 'live-session', lastSuccessfulSource: 'live-session' }
    })
    this.pushToRenderer()
  }

  ingestLiveClaudeRateLimits(event: ClaudeStatusLineRateLimits): void {
    // Why: attribution needs the selected account's config dir; until a fetch cycle captures it, drop posts rather than guess the account.
    const snapshot = this.lastClaudeAuthSnapshot
    if (!snapshot) {
      // Why: a member's vault dir names its own account, and a headless paired host may never run
      // the fetch that captures the snapshot, so its members' readings were lost (ORCA-1506).
      this.ingestLiveClaudeUsageForOtherAccount(event, { inactiveOnly: true })
      return
    }
    // Why: sessions of other accounts (or other runtimes) report their own quota; mixing them into the active account's bar would lie.
    if (normalizeClaudeConfigDir(event.configDir) !== snapshot.configDir) {
      // Why: a worktree-pinned (injected) session runs against its own managed
      // config dir and never becomes the globally active account, so its posts
      // used to be dropped outright — leaving that account's meter permanently
      // "not loaded" even though this is the freshest usage data available for
      // it. Attribute the post to its own account instead of discarding it.
      this.ingestLiveClaudeUsageForOtherAccount(event)
      return
    }
    // Capture the active model even when no usage window is fresh — the switcher
    // shows it independently of the usage bar.
    if (event.model) {
      this.lastLiveClaudeModel = { configDir: snapshot.configDir, model: event.model }
    }
    const freshSession = mapClaudeUsageWindow(event.fiveHour ?? undefined, 300)
    const freshWeekly = mapClaudeUsageWindow(event.sevenDay ?? undefined, 10080)
    if (!freshSession && !freshWeekly) {
      return
    }
    const selectedAccountId = this.claudeAccountIdResolver?.(this.claudeFetchTarget) ?? null
    if (selectedAccountId) {
      this.claudeLiveUsageReadings.record(selectedAccountId, {
        session: freshSession,
        weekly: freshWeekly,
        updatedAt: Date.now()
      })
    }
    const previous = this.state.claude
    // Why: statusline payloads can carry a single window; an absent one means "no update", not "cleared" — keep the other bar populated.
    const session = freshSession ?? previous?.session ?? null
    const weekly = freshWeekly ?? previous?.weekly ?? null
    if (
      previous?.status === 'ok' &&
      previous.usageMetadata?.source === 'live-session' &&
      Date.now() - previous.updatedAt < LIVE_CLAUDE_INGEST_DEDUPE_MS &&
      isSameUsageWindow(previous.session, session) &&
      isSameUsageWindow(previous.weekly, weekly)
    ) {
      return
    }
    this.activeFailureStreakByProvider.claude = 0
    this.updateState({
      ...this.state,
      claude: {
        provider: 'claude',
        session,
        weekly,
        // Why: the statusline payload has no Fable scoped window; keep the last OAuth-provided one visible.
        // Tradeoff: while live posts keep the OAuth poll gated, fableWeekly stays frozen until the session idles past the freshness window.
        fableWeekly: previous?.fableWeekly ?? null,
        updatedAt: Date.now(),
        error: null,
        status: 'ok',
        usageMetadata: {
          source: 'live-session',
          lastSuccessfulSource: 'live-session',
          credentialSource: previous?.usageMetadata?.credentialSource,
          authProvenance: snapshot.provenance
        }
      }
    })
  }

  /** Model label the live session last reported for `configDir`; null when none matches. */
  getActiveClaudeSessionModel(configDir: string | null): string | null {
    const captured = this.lastLiveClaudeModel
    if (!captured) {
      return null
    }
    return normalizeClaudeConfigDir(configDir) === captured.configDir ? captured.model : null
  }

  private trackActiveFailureStreak(
    provider: ActiveRateLimitProvider,
    fresh: ProviderRateLimits
  ): void {
    if (fresh.status === 'error') {
      this.activeFailureStreakByProvider[provider] = Math.min(
        this.activeFailureStreakByProvider[provider] + 1,
        MAX_ACTIVE_FAILURE_STREAK
      )
      return
    }
    if (fresh.status === 'ok' || fresh.status === 'unavailable') {
      this.activeFailureStreakByProvider[provider] = 0
    }
  }

  private withFetchingStatus(
    current: ProviderRateLimits | null,
    provider:
      | 'claude'
      | 'codex'
      | 'gemini'
      | 'opencode-go'
      | 'kimi'
      | 'minimax'
      | 'grok'
      | 'antigravity'
  ): ProviderRateLimits {
    if (!current) {
      return {
        provider,
        session: null,
        weekly: null,
        updatedAt: 0,
        error: null,
        status: 'fetching'
      }
    }
    // Why: keep a settled chip visible during background refetch so a persistently failing provider doesn't flash "…" → error each cycle.
    if (current.status === 'ok' || current.status === 'error' || current.status === 'unavailable') {
      return current
    }
    return { ...current, status: 'fetching' }
  }

  // Why: a usage fetch only reads, so it yields to an in-flight mutation of the same
  // account instead of taking the live-PTY gate — which used to make the usage of any
  // account with an open Claude terminal permanently unreadable.
  private withClaudeAccountOperation<T>(
    accountId: string | null,
    operation: () => Promise<T>
  ): Promise<T> {
    if (!accountId) {
      return operation()
    }
    return runManagedClaudeAccountRead(accountId, operation)
  }

  // Why: serializes prep+fetch against managed-account mutations so a fetch can't
  // interleave with an add/remove/switch of the account it reads (PR #6963).
  private fetchClaudeWithOwnership(
    target: NormalizedClaudeAccountSelectionTarget,
    claudeGeneration: number,
    signal: AbortSignal
  ): Promise<{
    limits: ProviderRateLimits
    provenance: string
    latestProvenance: string
  }> {
    const accountId = this.claudeAccountIdResolver?.(target) ?? null
    return this.withClaudeAccountOperation(accountId, async () => {
      const authPreparation = this.claudeAuthPreparationResolver
        ? await this.claudeAuthPreparationResolver(target)
        : undefined
      // Why: live statusLine ingestion attributes posts by the fetched account's configDir.
      this.rememberClaudeAuthSnapshot(authPreparation, claudeGeneration, target)
      const provenance = authPreparation?.provenance ?? 'system'
      const limits = await fetchClaudeRateLimits({
        authPreparation,
        allowPtyFallback: this.shouldAllowClaudePtyFallback(authPreparation),
        allowUsagePanelSupplement: this.shouldAllowClaudeUsagePanelSupplement(),
        networkProxySettings: this.networkProxySettingsResolver?.(),
        signal
      })
      const latestAuthPreparation = this.claudeAuthPreparationResolver
        ? await this.claudeAuthPreparationResolver(target)
        : undefined
      return {
        limits,
        provenance,
        latestProvenance: latestAuthPreparation?.provenance ?? 'system'
      }
    })
  }

  private async runFetchAllCycle(
    signal: AbortSignal,
    options?: { force?: boolean }
  ): Promise<void> {
    // Why: awaited before the captures below, which must not span an await.
    const miniMaxConfigResult = await this.resolveMiniMaxConfig()
    if (signal.aborted) {
      return
    }
    const claudeTarget = this.claudeFetchTarget
    // Why: capture before any await so an account switch during the fetch invalidates both the snapshot and the state apply.
    const claudeGeneration = this.claudeFetchGeneration
    const claudeAccountId = this.claudeAccountIdResolver?.(claudeTarget) ?? null
    const authRejectionRevision = claudeAccountId
      ? (this.claudeAuthRejectionRevision.get(claudeAccountId) ?? 0)
      : 0
    // Why: even a forced fetch must not rotate a throttled account's token —
    // retrying is what keeps the 429 alive. Publish the retry time instead.
    const claudeCooldownRetryAtMs = this.getActiveClaudeRefreshCooldownRetryAtMs()
    const codexTarget = this.codexFetchTarget
    const previousState = this.state
    // Why: a skipped Codex poll must not stop the other providers' cycle, so gate
    // only the Codex slot instead of returning early (#STA-4422).
    const codexHome = this.resolveCodexHome(codexTarget)
    const codexFetchGated = codexHome.skip
    const codexHomePath = codexHome.homePath
    const codexStateBeforeFetch =
      previousState.codex?.status === 'fetching' ? null : previousState.codex
    const codexProvenance = codexFetchGated
      ? null
      : this.getCodexProvenance(codexTarget, codexHomePath)
    const codexGeneration = this.codexFetchGeneration
    const openCodeGoConfig = this.openCodeGoConfigResolver?.()
    const cookie = openCodeGoConfig?.sessionCookie ?? ''
    const workspaceIdOverride = openCodeGoConfig?.workspaceIdOverride ?? ''
    const miniMaxCookie = miniMaxConfigResult.config.sessionCookie
    const miniMaxGroupId = miniMaxConfigResult.config.groupId
    const miniMaxModels = miniMaxConfigResult.config.models
    const geminiCliOAuthEnabled = this.geminiCliOAuthEnabledResolver?.() ?? false
    // Why: getState() is hot (renderer pushes + mobile snapshots); keep Grok's sync auth-file probe on fetch cycles instead.
    const grokAuthReadResult = readGrokAuthSession()
    this.grokAuthConfigured = grokAuthReadResult.status === 'ok'

    // Discard stale data on config change — it belongs to a different session/workspace.
    const currentConfigHash = `${cookie}|${workspaceIdOverride}`
    const opencodeConfigChanged = currentConfigHash !== this.lastOpencodeConfigHash
    if (opencodeConfigChanged) {
      this.lastOpencodeConfigHash = currentConfigHash
      this.opencodeFetchGeneration += 1
    }
    const opencodeGeneration = this.opencodeFetchGeneration

    const currentMiniMaxConfigHash = `${miniMaxCookie}|${miniMaxGroupId}|${miniMaxModels}|${miniMaxConfigResult.error ?? ''}`
    const miniMaxConfigChanged = currentMiniMaxConfigHash !== this.lastMiniMaxConfigHash
    if (miniMaxConfigChanged) {
      this.lastMiniMaxConfigHash = currentMiniMaxConfigHash
      this.minimaxFetchGeneration += 1
    }
    const miniMaxGeneration = this.minimaxFetchGeneration

    // Mark all providers fetching while keeping previous data visible (Codex is cleared separately on account change).
    this.updateState({
      ...previousState,
      claude:
        claudeCooldownRetryAtMs !== null
          ? this.withClaudeCooldownState(previousState.claude, claudeCooldownRetryAtMs)
          : this.withFetchingStatus(previousState.claude, 'claude'),
      // Why: a gated Codex cycle makes no attempt; a "fetching" chip would never settle.
      codex: codexFetchGated
        ? codexStateBeforeFetch
        : this.withFetchingStatus(previousState.codex, 'codex'),
      gemini: this.withFetchingStatus(previousState.gemini, 'gemini'),
      opencodeGo: opencodeConfigChanged
        ? this.withFetchingStatus(null, 'opencode-go')
        : this.withFetchingStatus(previousState.opencodeGo, 'opencode-go'),
      kimi: this.withFetchingStatus(previousState.kimi, 'kimi'),
      antigravity: this.withFetchingStatus(previousState.antigravity, 'antigravity'),
      minimax: miniMaxConfigChanged
        ? this.withFetchingStatus(null, 'minimax')
        : this.withFetchingStatus(previousState.minimax, 'minimax'),
      grok: this.withFetchingStatus(previousState.grok, 'grok')
    })

    const missingWslCodexHome =
      codexFetchGated || codexHomePath ? null : this.getMissingWslCodexHomeResult(codexTarget)
    const grokResultPromise = fetchGrokRateLimits({
      signal,
      authReadResult: grokAuthReadResult
    }).then(
      (value) => ({ status: 'fulfilled', value }) as const,
      (reason) => ({ status: 'rejected', reason }) as const
    )

    // Why: skip automated Claude fetches while a Retry-After window is open or a live session feed is fresher than the OAuth poll would be.
    const claudeFetchGated =
      claudeCooldownRetryAtMs !== null ||
      (!options?.force && this.shouldSkipAutomatedClaudeFetch(previousState.claude))

    const [claudeResult, codexResult, geminiResult, opencodeGoResult, kimiResult, miniMaxResult] =
      await Promise.allSettled([
        claudeFetchGated
          ? Promise.resolve({
              limits: previousState.claude as ProviderRateLimits,
              provenance: null,
              latestProvenance: null
            })
          : this.fetchClaudeWithOwnership(claudeTarget, claudeGeneration, signal),
        codexFetchGated
          ? Promise.resolve(previousState.codex as ProviderRateLimits)
          : (missingWslCodexHome ??
            fetchCodexRateLimits({
              codexHomePath,
              allowPtyFallback: this.shouldAllowCodexPtyFallback(),
              signal
            })),
        fetchGeminiRateLimits(geminiCliOAuthEnabled),
        fetchOpenCodeGoRateLimits(
          cookie,
          workspaceIdOverride || undefined,
          this.networkProxySettingsResolver?.()
        ),
        this.fetchKimiWithResolvedHome(),
        miniMaxConfigResult.error
          ? Promise.resolve(this.getMiniMaxCredentialError(miniMaxConfigResult.error))
          : fetchMiniMaxRateLimits({
              cookie: miniMaxCookie,
              groupId: miniMaxGroupId,
              models: miniMaxModels
            })
      ])

    if (signal.aborted) {
      return
    }

    const claude =
      claudeResult.status === 'fulfilled'
        ? claudeResult.value.limits
        : ({
            provider: 'claude',
            session: null,
            weekly: null,
            updatedAt: Date.now(),
            error:
              claudeResult.reason instanceof Error ? claudeResult.reason.message : 'Unknown error',
            status: 'error'
          } satisfies ProviderRateLimits)

    const codex =
      codexResult.status === 'fulfilled'
        ? codexResult.value
        : ({
            provider: 'codex',
            session: null,
            weekly: null,
            updatedAt: Date.now(),
            error:
              codexResult.reason instanceof Error ? codexResult.reason.message : 'Unknown error',
            status: 'error'
          } satisfies ProviderRateLimits)

    const gemini =
      geminiResult.status === 'fulfilled'
        ? geminiResult.value
        : ({
            provider: 'gemini',
            session: null,
            weekly: null,
            updatedAt: Date.now(),
            error:
              geminiResult.reason instanceof Error ? geminiResult.reason.message : 'Unknown error',
            status: 'error'
          } satisfies ProviderRateLimits)

    // Why: Antigravity shares Gemini credentials today; mirror the Gemini snapshot so its status-bar UI gets a real lifecycle instead of null.
    const antigravity: ProviderRateLimits = {
      ...gemini,
      provider: 'antigravity'
    }

    const opencodeGo =
      opencodeGoResult.status === 'fulfilled'
        ? opencodeGoResult.value
        : ({
            provider: 'opencode-go',
            session: null,
            weekly: null,
            monthly: null,
            updatedAt: Date.now(),
            error:
              opencodeGoResult.reason instanceof Error
                ? opencodeGoResult.reason.message
                : 'Unknown error',
            status: 'error'
          } satisfies ProviderRateLimits)

    const kimi =
      kimiResult.status === 'fulfilled'
        ? kimiResult.value
        : ({
            provider: 'kimi',
            session: null,
            weekly: null,
            updatedAt: Date.now(),
            error: kimiResult.reason instanceof Error ? kimiResult.reason.message : 'Unknown error',
            status: 'error'
          } satisfies ProviderRateLimits)

    const miniMax =
      miniMaxResult.status === 'fulfilled'
        ? miniMaxResult.value
        : ({
            provider: 'minimax',
            session: null,
            weekly: null,
            updatedAt: Date.now(),
            error:
              miniMaxResult.reason instanceof Error
                ? miniMaxResult.reason.message
                : 'Unknown error',
            status: 'error'
          } satisfies ProviderRateLimits)

    const latestCodexHome = this.resolveCodexHome(codexTarget)
    const claudeProvenance =
      claudeResult.status === 'fulfilled' ? claudeResult.value.provenance : null
    const latestClaudeProvenance =
      claudeResult.status === 'fulfilled' ? claudeResult.value.latestProvenance : null
    // Why: a finishing skip has no provenance, so an in-flight result must never be
    // applied as though the target had become the system default (#STA-4422).
    const shouldApplyCodex =
      !codexFetchGated &&
      !latestCodexHome.skip &&
      codexGeneration === this.codexFetchGeneration &&
      codexProvenance === this.getCodexProvenance(codexTarget, latestCodexHome.homePath)
    const codexBecameUnavailable =
      !codexFetchGated && latestCodexHome.skip && codexGeneration === this.codexFetchGeneration
    // Why: a gated cycle made no Claude attempt; applying its passthrough result would grow the failure streak and reset stale-policy clocks for free.
    const shouldApplyClaude =
      !claudeFetchGated &&
      claudeGeneration === this.claudeFetchGeneration &&
      claudeProvenance === latestClaudeProvenance &&
      this.isSameClaudeTarget(claudeTarget, this.claudeFetchTarget)
    const shouldApplyOpencode = opencodeGeneration === this.opencodeFetchGeneration
    const shouldApplyMiniMax = miniMaxGeneration === this.minimaxFetchGeneration

    if (shouldApplyClaude) {
      this.trackActiveFailureStreak('claude', claude)
    }
    if (shouldApplyCodex) {
      this.trackActiveFailureStreak('codex', codex)
    }
    this.trackActiveFailureStreak('gemini', gemini)
    this.trackActiveFailureStreak('antigravity', antigravity)
    if (shouldApplyOpencode) {
      this.trackActiveFailureStreak('opencode-go', opencodeGo)
    }
    this.trackActiveFailureStreak('kimi', kimi)
    if (shouldApplyMiniMax) {
      this.trackActiveFailureStreak('minimax', miniMax)
    }

    if (shouldApplyClaude) {
      this.recordClaudeAuthVerdict(claudeAccountId, claude, authRejectionRevision)
    }
    const claudeToApply = shouldApplyClaude
      ? this.recordClaudeRefreshThrottle(claudeAccountId, claude)
      : claude

    // Why: apply a Codex result only when provenance and generation still match, else a raced in-flight fetch overwrites the new account.
    this.updateState({
      ...this.state,
      claude: shouldApplyClaude
        ? this.resolveClaudeFetchApply(claudeToApply, previousState.claude, claudeAccountId)
        : this.state.claude,
      codex: shouldApplyCodex
        ? this.applyStalePolicy(codex, previousState.codex)
        : codexBecameUnavailable
          ? codexStateBeforeFetch
          : this.state.codex,
      gemini: this.applyStalePolicy(gemini, previousState.gemini),
      opencodeGo: shouldApplyOpencode
        ? opencodeConfigChanged
          ? opencodeGo
          : this.applyStalePolicy(opencodeGo, previousState.opencodeGo)
        : this.state.opencodeGo,
      kimi: this.applyStalePolicy(kimi, previousState.kimi),
      antigravity: this.applyStalePolicy(antigravity, previousState.antigravity),
      minimax: shouldApplyMiniMax
        ? miniMaxConfigChanged
          ? miniMax
          : this.applyStalePolicy(miniMax, previousState.minimax)
        : this.state.minimax
    })

    const grokResult = await grokResultPromise
    if (signal.aborted) {
      return
    }
    const grok =
      grokResult.status === 'fulfilled'
        ? grokResult.value
        : ({
            provider: 'grok',
            session: null,
            weekly: null,
            updatedAt: Date.now(),
            error: grokResult.reason instanceof Error ? grokResult.reason.message : 'Unknown error',
            status: 'error'
          } satisfies ProviderRateLimits)
    this.trackActiveFailureStreak('grok', grok)
    this.updateState({
      ...this.state,
      grok: this.applyStalePolicy(grok, previousState.grok)
    })
  }

  private async runFetchCodexOnlyCycle(signal: AbortSignal): Promise<void> {
    if (signal.aborted) {
      return
    }
    const codexTarget = this.codexFetchTarget
    const codexGeneration = this.codexFetchGeneration
    const codexHome = this.resolveCodexHome(codexTarget)
    // Why: return before the "fetching" mark — a skipped cycle never settles it (#STA-4422).
    if (codexHome.skip) {
      if (
        codexGeneration === this.codexFetchGeneration &&
        this.state.codex?.status === 'fetching'
      ) {
        this.updateState({ ...this.state, codex: null })
      }
      return
    }
    const codexHomePath = codexHome.homePath
    const codexProvenance = this.getCodexProvenance(codexTarget, codexHomePath)
    const previousState = this.state

    this.updateState({
      ...previousState,
      codex: this.withFetchingStatus(previousState.codex, 'codex')
    })

    const missingWslCodexHome = codexHomePath
      ? null
      : this.getMissingWslCodexHomeResult(codexTarget)
    const codex = await (
      missingWslCodexHome
        ? Promise.resolve(missingWslCodexHome)
        : fetchCodexRateLimits({
            codexHomePath,
            allowPtyFallback: this.shouldAllowCodexPtyFallback(),
            signal
          })
    ).catch(
      (err): ProviderRateLimits => ({
        provider: 'codex',
        session: null,
        weekly: null,
        updatedAt: Date.now(),
        error: err instanceof Error ? err.message : 'Unknown error',
        status: 'error'
      })
    )

    if (signal.aborted) {
      return
    }

    const latestCodexHome = this.resolveCodexHome(codexTarget)
    if (latestCodexHome.skip && codexGeneration === this.codexFetchGeneration) {
      this.updateState({
        ...this.state,
        codex: previousState.codex?.status === 'fetching' ? null : previousState.codex
      })
      return
    }
    const shouldApplyCodex =
      !latestCodexHome.skip &&
      codexGeneration === this.codexFetchGeneration &&
      codexProvenance === this.getCodexProvenance(codexTarget, latestCodexHome.homePath)

    if (shouldApplyCodex) {
      this.trackActiveFailureStreak('codex', codex)
    }
    this.updateState({
      ...this.state,
      codex: shouldApplyCodex ? this.applyStalePolicy(codex, previousState.codex) : this.state.codex
    })
  }

  private async runFetchClaudeOnlyCycle(
    signal: AbortSignal,
    options?: { force?: boolean }
  ): Promise<void> {
    if (signal.aborted) {
      return
    }
    // Why: skip automated Claude fetches while a Retry-After window is open or a live session feed is fresher than the OAuth poll would be.
    if (!options?.force && this.shouldSkipAutomatedClaudeFetch(this.state.claude)) {
      return
    }
    // Why: even a forced fetch must not rotate a throttled account's token —
    // retrying is what keeps the 429 alive. Publish the retry time instead.
    const claudeCooldownRetryAtMs = this.getActiveClaudeRefreshCooldownRetryAtMs()
    if (claudeCooldownRetryAtMs !== null) {
      const cooldownState = this.withClaudeCooldownState(this.state.claude, claudeCooldownRetryAtMs)
      if (cooldownState !== this.state.claude) {
        this.updateState({ ...this.state, claude: cooldownState })
      }
      return
    }
    const claudeTarget = this.claudeFetchTarget
    // Why: capture before any await so an account switch during the fetch invalidates both the snapshot and the state apply.
    const claudeGeneration = this.claudeFetchGeneration
    const claudeAccountId = this.claudeAccountIdResolver?.(claudeTarget) ?? null
    const authRejectionRevision = claudeAccountId
      ? (this.claudeAuthRejectionRevision.get(claudeAccountId) ?? 0)
      : 0
    const previousState = this.state

    this.updateState({
      ...previousState,
      claude: this.withFetchingStatus(previousState.claude, 'claude')
    })

    const result = await this.fetchClaudeWithOwnership(
      claudeTarget,
      claudeGeneration,
      signal
    ).catch((err) => ({
      limits: {
        provider: 'claude',
        session: null,
        weekly: null,
        updatedAt: Date.now(),
        error: err instanceof Error ? err.message : 'Unknown error',
        status: 'error'
      } satisfies ProviderRateLimits,
      provenance: null,
      latestProvenance: null
    }))

    if (signal.aborted) {
      return
    }

    const shouldApplyClaude =
      claudeGeneration === this.claudeFetchGeneration &&
      result.provenance === result.latestProvenance &&
      this.isSameClaudeTarget(claudeTarget, this.claudeFetchTarget)

    if (shouldApplyClaude) {
      this.trackActiveFailureStreak('claude', result.limits)
      this.recordClaudeAuthVerdict(claudeAccountId, result.limits, authRejectionRevision)
    }
    const appliedLimits = shouldApplyClaude
      ? this.recordClaudeRefreshThrottle(claudeAccountId, result.limits)
      : result.limits
    this.updateState({
      ...this.state,
      claude: shouldApplyClaude
        ? this.resolveClaudeFetchApply(appliedLimits, previousState.claude, claudeAccountId)
        : this.state.claude
    })
  }

  private async runFetchGrokOnlyCycle(signal: AbortSignal): Promise<void> {
    if (signal.aborted) {
      return
    }
    const previousState = this.state
    const grokAuthReadResult = readGrokAuthSession()
    this.grokAuthConfigured = grokAuthReadResult.status === 'ok'

    this.updateState({
      ...previousState,
      grok: this.withFetchingStatus(previousState.grok, 'grok')
    })

    const grok = await fetchGrokRateLimits({
      signal,
      authReadResult: grokAuthReadResult
    }).catch(
      (err): ProviderRateLimits => ({
        provider: 'grok',
        session: null,
        weekly: null,
        updatedAt: Date.now(),
        error: err instanceof Error ? err.message : 'Unknown error',
        status: 'error'
      })
    )

    if (signal.aborted) {
      return
    }

    this.trackActiveFailureStreak('grok', grok)
    this.updateState({
      ...this.state,
      grok: this.applyStalePolicy(grok, previousState.grok)
    })
  }

  private applyStalePolicy(
    fresh: ProviderRateLimits,
    previous: ProviderRateLimits | null
  ): ProviderRateLimits {
    // Fresh data is fine — use it
    if (fresh.status === 'ok') {
      return {
        ...fresh,
        usageMetadata: {
          ...fresh.usageMetadata,
          lastSuccessfulSource:
            fresh.usageMetadata?.source ?? fresh.usageMetadata?.lastSuccessfulSource
        }
      }
    }

    // Explicitly unavailable (e.g. setting cleared): discard stale data so the UI shows the provider as disabled/unconfigured.
    if (fresh.status === 'unavailable') {
      return fresh
    }

    const previousHasData = Boolean(
      previous?.session ||
      previous?.weekly ||
      previous?.fableWeekly ||
      previous?.monthly ||
      (previous?.buckets && previous.buckets.length > 0)
    )

    // No previous data to fall back on
    if (!previous || !previousHasData) {
      return fresh
    }

    // Previous data is too old — don't show stale data
    const now = Date.now()
    const staleThresholdMs =
      fresh.usageMetadata?.failureKind === 'rate-limited'
        ? RATE_LIMITED_STALE_THRESHOLD_MS
        : STALE_THRESHOLD_MS
    // Why an exhausted window outlives the threshold: "weekly hit 100%, resets Thursday"
    // stays true for days, and dropping it left the one account that cannot be re-measured
    // — a live terminal defers its own account's refresh — with no quota at all, so the
    // auto-switch had nothing to decide on. It ages out as soon as that reset passes.
    if (now - previous.updatedAt > staleThresholdMs && !findUnresetExhaustedWindow(previous, now)) {
      return fresh
    }

    // Why: keep showing a recent snapshot through repeated transient failures until it ages out, so the bar doesn't flap to empty.
    return {
      ...previous,
      error: fresh.error,
      status: 'error',
      usageMetadata: {
        ...previous.usageMetadata,
        ...fresh.usageMetadata,
        lastSuccessfulSource:
          previous.usageMetadata?.lastSuccessfulSource ?? previous.usageMetadata?.source
      }
    }
  }

  private buildInactiveArray(
    cache: Map<string, ProviderRateLimits>,
    fetching: Set<string>
  ): InactiveAccountUsage[] {
    const result: InactiveAccountUsage[] = []
    for (const [accountId, limits] of cache) {
      result.push({
        accountId,
        rateLimits: limits,
        updatedAt: limits.updatedAt,
        isFetching: fetching.has(accountId)
      })
    }
    // Why: include fetching-but-uncached accounts so the renderer shows a loading indicator for newly added accounts.
    for (const accountId of fetching) {
      if (!cache.has(accountId)) {
        result.push({
          accountId,
          rateLimits: null,
          updatedAt: 0,
          isFetching: true
        })
      }
    }
    return result
  }

  private updateState(next: InternalRateLimitState): void {
    this.state = next
    this.pushToRenderer()
  }

  private pushToRenderer(): void {
    const state = this.getState()
    for (const listener of this.stateListeners) {
      try {
        listener(state)
      } catch {
        // ignore — one bad listener must not break the others
      }
    }
    if (!this.mainWindow || this.mainWindow.isDestroyed()) {
      return
    }
    this.mainWindow.webContents.send('rateLimits:update', state)
  }
}
