import { describe, expect, it } from 'vitest'
import { decodeAccountsSnapshot } from '../components/accounts-snapshot'
import {
  newTabAccountChoicesOf,
  newTabAccountParamsOf,
  newTabAccountProviderOf
} from './new-tab-account-choices'

const T = 1_700_000_000_000
const tokenVerdict = (accountId: string, state: string) => ({
  accountId,
  state: 'authenticated',
  token: { state, checkedAt: T }
})
const snapshotOf = (activeAccountId: string | null) =>
  decodeAccountsSnapshot({
    claude: {
      accounts: [
        { id: 'oauth', email: 'shared@acme.dev' },
        { id: 'tok-1', email: 'one@acme.dev', longLivedTokenSetAt: T },
        { id: 'tok-2', email: 'two@acme.dev', longLivedTokenSetAt: T },
        { id: 'tok-bad', email: 'bad@acme.dev', longLivedTokenSetAt: T },
        {
          id: 'wsl',
          email: 'wsl@acme.dev',
          longLivedTokenSetAt: T,
          managedAuthRuntime: 'wsl',
          wslDistro: 'Ubuntu'
        }
      ],
      activeAccountId
    },
    codex: { accounts: [{ id: 'cx', email: 'cx@acme.dev', updatedAt: T }], activeAccountId: null },
    rateLimits: {
      claude: null,
      codex: null,
      inactiveClaudeAccounts: [],
      inactiveCodexAccounts: [],
      claudeAccountAuth: [
        tokenVerdict('tok-1', 'verified'),
        tokenVerdict('tok-2', 'verified'),
        tokenVerdict('tok-bad', 'rejected'),
        tokenVerdict('wsl', 'verified')
      ]
    }
  })

describe('newTabAccountChoicesOf', () => {
  it('offers only host Claude accounts whose long-lived token the host verified, since a phone cannot /login', () => {
    const choices = newTabAccountChoicesOf(snapshotOf(null), 'claude', T)
    expect(choices.accounts.map((one) => one.id)).toEqual(['tok-1', 'tok-2'])
    expect(choices.defaultId).toBe('tok-1')
  })

  it("defaults to the desktop's global selection when it has a token", () => {
    expect(newTabAccountChoicesOf(snapshotOf('tok-2'), 'claude', T).defaultId).toBe('tok-2')
    expect(newTabAccountChoicesOf(snapshotOf('oauth'), 'claude', T).defaultId).toBe('tok-1')
  })

  it('offers every host Codex account', () => {
    expect(
      newTabAccountChoicesOf(snapshotOf(null), 'codex', T).accounts.map((one) => one.id)
    ).toEqual(['cx'])
  })
})

describe('newTabAccountChoicesOf labels', () => {
  it('names the workspace only when two choices share an email, so the rows can be told apart', () => {
    const snapshot = decodeAccountsSnapshot({
      claude: {
        accounts: [
          { id: 'c-1', email: 'me@acme.dev', organizationName: 'Acme', longLivedTokenSetAt: T },
          { id: 'c-2', email: 'me@acme.dev', organizationName: null, longLivedTokenSetAt: T },
          { id: 'c-3', email: 'solo@acme.dev', organizationName: 'Acme', longLivedTokenSetAt: T }
        ],
        activeAccountId: null
      },
      codex: {
        accounts: [
          { id: 'x-1', email: 'me@acme.dev', workspaceLabel: 'Personal', updatedAt: T },
          { id: 'x-2', email: 'me@acme.dev', workspaceLabel: 'Acme Team', updatedAt: T }
        ],
        activeAccountId: null
      },
      rateLimits: {
        claude: null,
        codex: null,
        inactiveClaudeAccounts: [],
        inactiveCodexAccounts: [],
        claudeAccountAuth: ['c-1', 'c-2', 'c-3'].map((id) => tokenVerdict(id, 'verified'))
      }
    })
    expect(newTabAccountChoicesOf(snapshot, 'codex', T).accounts.map((one) => one.label)).toEqual([
      'me@acme.dev (Personal)',
      'me@acme.dev (Acme Team)'
    ])
    expect(newTabAccountChoicesOf(snapshot, 'claude', T).accounts.map((one) => one.label)).toEqual([
      'me@acme.dev (Acme)',
      'me@acme.dev',
      'solo@acme.dev'
    ])
  })
})

describe('newTabAccountParamsOf', () => {
  it('sends no id for the default, so the worktree pin still wins on the host', () => {
    expect(newTabAccountParamsOf('claude', null)).toEqual({})
    expect(newTabAccountParamsOf('claude', 'tok-2')).toEqual({ claudeAccountId: 'tok-2' })
    expect(newTabAccountParamsOf('codex', 'cx')).toEqual({ codexAccountId: 'cx' })
    expect(newTabAccountProviderOf('claude-agent-teams')).toBe('claude')
    expect(newTabAccountProviderOf('gemini')).toBeNull()
  })
})
