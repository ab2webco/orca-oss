import { beforeEach, describe, expect, it, vi } from 'vitest'
import { RateLimitService } from './service'
import { checkManagedClaudeLongLivedToken } from './claude-long-lived-token-check'
import { resetRateLimitProviderMocks } from './rate-limit-service-test-harness'

vi.mock('./claude-fetcher', () => ({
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
vi.mock('./claude-long-lived-token-check', () => ({ checkManagedClaudeLongLivedToken: vi.fn() }))
vi.mock('../claude-accounts/managed-auth-path', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getClaudeManagedAccountsRoot: () => '/vaults'
}))

const NOW = Date.UTC(2026, 10, 30, 12, 0, 0)
const ACCOUNTS = [
  { id: 'tess', managedAuthPath: '/vaults/tess/auth' },
  { id: 'uma', managedAuthPath: '/vaults/uma/auth' }
]

function createService(): RateLimitService {
  const service = new RateLimitService()
  service.setInactiveClaudeAccountsResolver(() => ACCOUNTS)
  service.setManagedClaudeAccountsResolver(() => ACCOUNTS)
  return service
}

const tokenOf = (service: RateLimitService, accountId: string) =>
  service.getState().claudeAccountAuth?.find((one) => one.accountId === accountId)?.token

describe('long-lived tokens checked before a member pick (ORCA-1506)', () => {
  beforeEach(() => {
    resetRateLimitProviderMocks()
    vi.mocked(checkManagedClaudeLongLivedToken).mockReset()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
  })

  it('publishes the check for an account no sign-in check has run on', async () => {
    vi.mocked(checkManagedClaudeLongLivedToken).mockImplementation(async (account) =>
      account.id === 'tess' ? { state: 'verified', checkedAt: NOW } : null
    )
    const service = createService()

    await service.checkClaudeLongLivedTokensForPick()

    expect(tokenOf(service, 'tess')).toEqual({ state: 'verified', checkedAt: NOW })
    expect(tokenOf(service, 'uma')).toBeUndefined()
  })

  it('reuses a verified check for an hour and retries an undecided one after a minute', async () => {
    vi.mocked(checkManagedClaudeLongLivedToken).mockImplementation(async (account) => ({
      state: account.id === 'tess' ? 'verified' : 'undecided',
      checkedAt: Date.now()
    }))
    const service = createService()
    await service.checkClaudeLongLivedTokensForPick()

    vi.setSystemTime(NOW + 60_000)
    await service.checkClaudeLongLivedTokensForPick()
    vi.setSystemTime(NOW + 60 * 60_000)
    await service.checkClaudeLongLivedTokensForPick()

    const checked = vi.mocked(checkManagedClaudeLongLivedToken).mock.calls.map(([one]) => one.id)
    expect(checked.filter((id) => id === 'tess')).toHaveLength(2)
    expect(checked.filter((id) => id === 'uma')).toHaveLength(3)
  })

  // Why: a paired host may never run the fetch that captures where the selected account's posts go.
  it("keeps a member's statusline reading on a host that has not fetched usage yet", () => {
    const service = createService()

    service.ingestLiveClaudeRateLimits({
      configDir: '/vaults/tess/auth',
      fiveHour: { used_percentage: 42, resets_at: NOW / 1000 + 3600 },
      sevenDay: { used_percentage: 17, resets_at: NOW / 1000 + 86_400 }
    })

    const reading = service
      .getState()
      .inactiveClaudeAccounts.find((one) => one.accountId === 'tess')?.rateLimits
    expect(reading).toMatchObject({
      status: 'ok',
      session: { usedPercent: 42 },
      weekly: { usedPercent: 17 }
    })
    expect(service.getState().claude).toBeNull()
  })

  it('still drops a post from the selected account before a fetch says where it belongs', () => {
    const service = createService()
    service.setInactiveClaudeAccountsResolver(() => ACCOUNTS.filter((one) => one.id !== 'tess'))

    service.ingestLiveClaudeRateLimits({
      configDir: '/vaults/tess/auth',
      fiveHour: { used_percentage: 42 },
      sevenDay: null
    })

    expect(service.getState().inactiveClaudeAccounts).toEqual([])
  })
})
