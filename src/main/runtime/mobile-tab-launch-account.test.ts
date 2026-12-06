import { describe, expect, it } from 'vitest'
import type { ClaudeAccountAuthVerdict } from '../../shared/claude-account-auth-verdict'
import type { AccountListEntry } from '../../shared/managed-account-list-entries'
import { mobileTabLaunchAccountOf } from './mobile-tab-launch-account'

const NOW = Date.UTC(2026, 11, 6)

function claudeEntry(id: string, extra: Partial<AccountListEntry> = {}): AccountListEntry {
  return {
    provider: 'claude',
    id,
    email: `${id}@example.com`,
    active: false,
    runtime: 'host',
    wslDistro: null,
    authMethod: 'subscription-oauth',
    quota: null,
    auth: null,
    ...extra
  } as AccountListEntry
}

function verdict(
  accountId: string,
  extra: Partial<ClaudeAccountAuthVerdict>
): ClaudeAccountAuthVerdict {
  return {
    accountId,
    state: 'authenticated',
    checkedAt: NOW,
    failure: null,
    undecided: null,
    undecidedAt: null,
    checking: false,
    ...extra
  }
}

const verifiedToken = (id: string): AccountListEntry =>
  claudeEntry(id, {
    longLivedToken: true,
    auth: verdict(id, { token: { state: 'verified', checkedAt: NOW } })
  })

const base = {
  agent: 'claude-agent-teams' as const,
  explicit: {},
  hostLocal: true,
  worktreePin: { claude: null, codex: null },
  globalActiveId: { claude: null, codex: null },
  entries: [verifiedToken('scloud')],
  now: NOW
}

describe('mobileTabLaunchAccountOf', () => {
  it('launches on a verified-token account when the global selection is the shared login', () => {
    expect(mobileTabLaunchAccountOf(base)).toEqual({ claudeAccountId: 'scloud' })
  })

  it('launches on a verified token even when its usage reads near the limit', () => {
    const near = verifiedToken('scloud')
    near.quota = {
      status: 'ok',
      session: { usedPercent: 100, resetsAt: NOW + 3_600_000 },
      weekly: null,
      updatedAt: NOW
    } as AccountListEntry['quota']
    expect(mobileTabLaunchAccountOf({ ...base, entries: [near] })).toEqual({
      claudeAccountId: 'scloud'
    })
  })

  it('takes the phone choice over every default', () => {
    expect(
      mobileTabLaunchAccountOf({
        ...base,
        explicit: { claudeAccountId: 'picked' },
        worktreePin: { claude: 'pinned', codex: null },
        globalActiveId: { claude: 'global', codex: null }
      })
    ).toEqual({ claudeAccountId: 'picked' })
  })

  it('passes the worktree pin, then the global selection, as the explicit account', () => {
    expect(
      mobileTabLaunchAccountOf({
        ...base,
        worktreePin: { claude: 'pinned', codex: null },
        globalActiveId: { claude: 'global', codex: null }
      })
    ).toEqual({ claudeAccountId: 'pinned' })
    expect(
      mobileTabLaunchAccountOf({ ...base, globalActiveId: { claude: 'global', codex: null } })
    ).toEqual({ claudeAccountId: 'global' })
  })

  it('keeps the global login only when no usable managed account exists', () => {
    expect(mobileTabLaunchAccountOf({ ...base, entries: [] })).toEqual({})
    const signedOut = claudeEntry('dead', {
      auth: verdict('dead', { state: 'failed' })
    })
    expect(mobileTabLaunchAccountOf({ ...base, entries: [signedOut] })).toEqual({})
    expect(mobileTabLaunchAccountOf({ ...base, entries: null })).toEqual({})
  })

  it('picks a codex account for a codex tab and none for an agent Orca keeps no accounts for', () => {
    const codex = { ...verifiedToken('cx'), provider: 'codex' } as AccountListEntry
    expect(mobileTabLaunchAccountOf({ ...base, agent: 'codex', entries: [codex] })).toEqual({
      codexAccountId: 'cx'
    })
    expect(mobileTabLaunchAccountOf({ ...base, agent: 'gemini' })).toEqual({})
  })

  it('leaves SSH and WSL workspaces to their own host and refuses a choice for them', () => {
    expect(mobileTabLaunchAccountOf({ ...base, hostLocal: false })).toEqual({})
    expect(() =>
      mobileTabLaunchAccountOf({
        ...base,
        hostLocal: false,
        explicit: { claudeAccountId: 'picked' }
      })
    ).toThrow('only to a workspace on this host')
  })

  it('refuses an account of the wrong provider or for a plain shell', () => {
    expect(() => mobileTabLaunchAccountOf({ ...base, explicit: { codexAccountId: 'cx' } })).toThrow(
      'cannot launch on that managed account'
    )
    expect(() =>
      mobileTabLaunchAccountOf({ ...base, agent: undefined, explicit: { claudeAccountId: 'a' } })
    ).toThrow('cannot launch on that managed account')
  })
})
