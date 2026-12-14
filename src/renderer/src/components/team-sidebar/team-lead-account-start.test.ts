import { describe, expect, it } from 'vitest'
import type { NewTabAccountRow } from '../../../../shared/new-tab-account-choice'
import { leadAccountStartOf } from './team-lead-account-start'

const row = (id: string, over: Partial<NewTabAccountRow> = {}): NewTabAccountRow => ({
  id,
  email: `${id}@example.test`,
  disabled: null,
  inUseBy: [],
  otherModel: false,
  usedPercent: 10,
  sessionPercent: 10,
  weeklyPercent: 20,
  ...over
})

const picker = (rows: NewTabAccountRow[], defaultId: string | null) => ({
  choice: { kind: 'picker' as const, defaultId, rows }
})

describe('leadAccountStartOf', () => {
  it('starts at once on the system login when the host has no managed Claude account', () => {
    expect(leadAccountStartOf({ choice: { kind: 'own-login' } }, null)).toEqual({
      kind: 'direct',
      accountId: null,
      known: true
    })
  })

  it('starts at once with no account line while the accounts are not read', () => {
    expect(leadAccountStartOf(null, 'acct-a')).toEqual({
      kind: 'direct',
      accountId: null,
      known: false
    })
  })

  it('starts at once on the only account, and says when it cannot be used', () => {
    expect(leadAccountStartOf(picker([row('acct-a')], 'acct-a'), null)).toEqual({
      kind: 'direct',
      accountId: 'acct-a',
      known: true
    })
    expect(
      leadAccountStartOf(picker([row('acct-a', { disabled: 'limited' })], null), null)
    ).toEqual({ kind: 'blocked', accountId: 'acct-a', reason: 'limited' })
  })

  it("with several accounts, preselects the project's last one while it can still be used", () => {
    const rows = [row('acct-a'), row('acct-b')]
    expect(leadAccountStartOf(picker(rows, 'acct-a'), 'acct-b')).toEqual({
      kind: 'pick',
      rows,
      preselectedId: 'acct-b'
    })
  })

  it('falls back to the most-quota pick when the remembered account is gone or limited', () => {
    const rows = [row('acct-a'), row('acct-b', { disabled: 'limited' })]
    expect(leadAccountStartOf(picker(rows, 'acct-a'), 'acct-b')).toMatchObject({
      preselectedId: 'acct-a'
    })
    expect(leadAccountStartOf(picker(rows, 'acct-a'), 'acct-gone')).toMatchObject({
      preselectedId: 'acct-a'
    })
  })

  it('preselects the first usable account when the native pick finds none free', () => {
    const rows = [row('acct-a', { disabled: 'signed-out' }), row('acct-b'), row('acct-c')]
    expect(leadAccountStartOf(picker(rows, null), null)).toMatchObject({
      kind: 'pick',
      preselectedId: 'acct-b'
    })
  })
})
