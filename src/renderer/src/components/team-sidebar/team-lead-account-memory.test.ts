// @vitest-environment happy-dom

import { beforeEach, describe, expect, it } from 'vitest'
import { rememberLeadAccount, rememberedLeadAccountOf } from './team-lead-account-memory'

describe('lead account memory', () => {
  beforeEach(() => window.localStorage.clear())

  it('keeps the account a lead started on, per project', () => {
    rememberLeadAccount('repo-a', 'acct-1')
    rememberLeadAccount('repo-b', 'acct-2')

    expect(rememberedLeadAccountOf('repo-a')).toBe('acct-1')
    expect(rememberedLeadAccountOf('repo-b')).toBe('acct-2')
    expect(rememberedLeadAccountOf('repo-c')).toBeNull()
  })

  it('forgets a project whose lead started on the system login', () => {
    rememberLeadAccount('repo-a', 'acct-1')
    rememberLeadAccount('repo-a', null)

    expect(rememberedLeadAccountOf('repo-a')).toBeNull()
  })

  it('reads a damaged store as nothing remembered', () => {
    window.localStorage.setItem('orca.teamLead.accountByRepo', '{not json')

    expect(rememberedLeadAccountOf('repo-a')).toBeNull()
    rememberLeadAccount('repo-a', 'acct-1')
    expect(rememberedLeadAccountOf('repo-a')).toBe('acct-1')
  })
})
