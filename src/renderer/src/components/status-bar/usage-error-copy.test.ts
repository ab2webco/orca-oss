import { describe, expect, it, vi } from 'vitest'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string) => fallback
}))

import type { ProviderRateLimits } from '../../../../shared/rate-limit-types'
import {
  getProviderDisplayName,
  getProviderUsageErrorMessage,
  getProviderUsageStatusLabel
} from './usage-error-copy'

describe('getProviderDisplayName', () => {
  it('returns the Antigravity brand name', () => {
    expect(getProviderDisplayName('antigravity')).toBe('Antigravity')
  })

  it('returns the MiniMax brand name', () => {
    expect(getProviderDisplayName('minimax')).toBe('MiniMax')
  })

  it('returns the existing provider brand names', () => {
    expect(getProviderDisplayName('claude')).toBe('Claude')
    expect(getProviderDisplayName('codex')).toBe('Codex')
    expect(getProviderDisplayName('gemini')).toBe('Gemini')
    expect(getProviderDisplayName('opencode-go')).toBe('OpenCode Go')
    expect(getProviderDisplayName('kimi')).toBe('Kimi')
    expect(getProviderDisplayName('grok')).toBe('Grok')
  })

  it('falls back to the raw provider id when no mapping exists', () => {
    // Why: provider id is a closed union, but TypeScript may not enforce
    // exhaustiveness on dynamic callers. Fallback keeps logging safe.
    expect(getProviderDisplayName('unknown-provider' as never)).toBe('unknown-provider')
  })
})

const claudeStale = (authProvenance: string): ProviderRateLimits => ({
  provider: 'claude',
  session: null,
  weekly: null,
  updatedAt: 1,
  error: 'OAuth access token has expired. Re-authenticate to continue.',
  status: 'error',
  usageMetadata: { failureKind: 'stale-token', authProvenance }
})

describe('an expired machine-wide Claude login', () => {
  // Why: the owner saw 'Refreshing sign-in' for hours; Orca never refreshes the system login.
  it('reads Session expired with the fix in its tooltip, never Refreshing', () => {
    expect(getProviderUsageStatusLabel(claudeStale('system'))).toBe('Session expired')
    expect(getProviderUsageErrorMessage(claudeStale('system'))).toBe(
      'The Claude login on this computer expired. Run claude login in a terminal, or pick an account in Settings > Accounts.'
    )
  })

  it('keeps Refreshing sign-in for a managed account Orca refreshes itself', () => {
    expect(getProviderUsageStatusLabel(claudeStale('managed'))).toBe('Refreshing sign-in')
  })
})
