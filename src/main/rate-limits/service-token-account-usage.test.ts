import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RateLimitService } from './service'
import { fetchClaudeRateLimits, fetchManagedAccountUsage } from './claude-fetcher'
import { ClaudeLiveUsageReadingStore } from './claude-token-account-usage'
import { OAuthUsageError } from './claude-oauth-usage-error'
import { errorProvider, resetRateLimitProviderMocks } from './rate-limit-service-test-harness'

vi.mock('./claude-fetcher', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchClaudeRateLimits: vi.fn(),
  fetchManagedAccountUsage: vi.fn()
}))
vi.mock('./codex-fetcher', () => ({
  consumeCodexRateLimitResetCredit: vi.fn(),
  fetchCodexRateLimits: vi.fn()
}))
vi.mock('./gemini-usage-fetcher', () => ({ fetchGeminiRateLimits: vi.fn() }))
vi.mock('./kimi-fetcher', () => ({ fetchKimiRateLimits: vi.fn() }))
vi.mock('./opencode-go-usage-fetcher', () => ({ fetchOpenCodeGoRateLimits: vi.fn() }))
vi.mock('./minimax-fetcher', () => ({ fetchMiniMaxRateLimits: vi.fn() }))
vi.mock('./grok-fetcher', () => ({ fetchGrokRateLimits: vi.fn() }))
vi.mock('./grok-auth', () => ({ readGrokAuthSession: vi.fn(() => ({ status: 'missing' })) }))
vi.mock('../minimax/minimax-cookie-store', () => ({ hasMiniMaxSessionCookie: vi.fn(() => false) }))
vi.mock('../claude-accounts/managed-auth-path', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getClaudeManagedAccountsRoot: () => '/vaults'
}))
vi.mock('../claude-accounts/run-managed-claude-account-mutation', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  // Why: 'tess' and 'uma' launch on a long-lived token; 'vic' only has a /login.
  managedAccountLaunchesOnLongLivedToken: (accountId: string) => accountId !== 'vic'
}))

const NOW = Date.UTC(2026, 11, 11, 13, 0, 0)
const ACCOUNTS = [
  { id: 'tess', managedAuthPath: '/vaults/tess/auth' },
  { id: 'uma', managedAuthPath: '/vaults/uma/auth' },
  { id: 'vic', managedAuthPath: '/vaults/vic/auth' }
]

let dir: string

function createService(readingsFile: string | null = join(dir, 'readings.json')): RateLimitService {
  const service = new RateLimitService({
    claudeLiveUsageReadings: new ClaudeLiveUsageReadingStore(readingsFile)
  })
  service.setInactiveClaudeAccountsResolver(() => ACCOUNTS)
  service.setManagedClaudeAccountsResolver(() => ACCOUNTS)
  return service
}

function rowOf(service: RateLimitService, accountId: string) {
  return service.getState().inactiveClaudeAccounts.find((one) => one.accountId === accountId)
    ?.rateLimits
}

function postFromSession(service: RateLimitService, accountId: string, five: number, week: number) {
  service.ingestLiveClaudeRateLimits({
    configDir: `/vaults/${accountId}/auth`,
    fiveHour: { used_percentage: five, resets_at: NOW / 1000 + 3600 },
    sevenDay: { used_percentage: week, resets_at: NOW / 1000 + 5 * 86_400 }
  })
}

// Why: the usage endpoint answers 403 "OAuth token does not meet scope requirement user:profile"
// to a `claude setup-token` token (probed 2026-12-11), so a token account read through its stored
// /login fails whenever that login is gone; the switcher then read it as signed out.
describe('usage of an account that launches on a long-lived token (ORCA-1713)', () => {
  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'orca-token-usage-'))
    resetRateLimitProviderMocks()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
  })
  afterEach(() => {
    vi.useRealTimers()
    rmSync(dir, { recursive: true, force: true })
  })

  it('reads "no reading yet", not a sign-in error, until one of its sessions reports', async () => {
    vi.mocked(fetchManagedAccountUsage).mockImplementation(async (account) => {
      if (account.id === 'uma') {
        throw new OAuthUsageError(
          'OAuth token does not meet scope requirement user:profile',
          403,
          true
        )
      }
      return errorProvider('claude', 'No credentials')
    })
    const service = createService()

    await service.fetchInactiveClaudeAccountsOnOpen()

    for (const accountId of ['tess', 'uma']) {
      expect(rowOf(service, accountId)).toMatchObject({
        status: 'error',
        session: null,
        weekly: null,
        usageMetadata: { awaitingLiveReading: true }
      })
    }
    // An account with no token keeps telling the user its login is the problem.
    expect(rowOf(service, 'vic')).toMatchObject({ status: 'error', error: 'No credentials' })
    expect(rowOf(service, 'vic')?.usageMetadata?.awaitingLiveReading).toBeUndefined()
  })

  it("shows its sessions' last reading after a failed read, and after a restart", async () => {
    vi.mocked(fetchManagedAccountUsage).mockResolvedValue(errorProvider('claude', 'No credentials'))
    const service = createService()
    postFromSession(service, 'tess', 42, 17)

    vi.setSystemTime(NOW + 40 * 60_000)
    await service.fetchInactiveClaudeAccountsOnOpen()
    const restarted = createService()
    await restarted.fetchInactiveClaudeAccountsOnOpen()

    for (const one of [service, restarted]) {
      expect(rowOf(one, 'tess')).toMatchObject({
        status: 'ok',
        session: { usedPercent: 42 },
        weekly: { usedPercent: 17 },
        updatedAt: NOW,
        usageMetadata: { source: 'live-session' }
      })
    }
  })

  it('drops a window once it resets and goes back to "no reading yet" when none holds', async () => {
    vi.mocked(fetchManagedAccountUsage).mockResolvedValue(errorProvider('claude', 'No credentials'))
    const service = createService()
    postFromSession(service, 'tess', 42, 17)

    vi.setSystemTime(NOW + 2 * 3600_000)
    await service.fetchInactiveClaudeAccountsOnOpen()
    expect(rowOf(service, 'tess')).toMatchObject({ session: null, weekly: { usedPercent: 17 } })

    vi.setSystemTime(NOW + 6 * 86_400_000)
    const later = createService()
    await later.fetchInactiveClaudeAccountsOnOpen()
    expect(rowOf(later, 'tess')?.usageMetadata?.awaitingLiveReading).toBe(true)
  })

  it('keeps the selected token account on its session reading when the poll fails', async () => {
    vi.mocked(fetchClaudeRateLimits).mockResolvedValue({
      ...errorProvider('claude', 'Claude usage is rate limited right now.'),
      usageMetadata: { failureKind: 'rate-limited' }
    })
    const service = createService()
    service.setClaudeAccountIdResolver(() => 'tess')
    service.setClaudeAuthPreparationResolver(async () => ({
      configDir: '/vaults/tess/auth',
      envPatch: { CLAUDE_CONFIG_DIR: '/vaults/tess/auth' },
      stripAuthEnv: true,
      provenance: 'managed:tess'
    }))

    await service.refreshClaudeForTarget()
    expect(service.getState().claude).toMatchObject({
      status: 'error',
      usageMetadata: { awaitingLiveReading: true }
    })

    postFromSession(service, 'tess', 55, 30)
    expect(service.getState().claude?.session?.usedPercent).toBe(55)
    vi.setSystemTime(NOW + 40 * 60_000)
    await service.refreshClaudeForTarget()
    expect(service.getState().claude).toMatchObject({
      status: 'ok',
      session: { usedPercent: 55 },
      weekly: { usedPercent: 30 }
    })
  })
})
