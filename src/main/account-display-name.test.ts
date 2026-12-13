import { describe, expect, it } from 'vitest'
import { normalizeAccountDisplayName, renameManagedAccount } from './account-display-name'

describe('account display names', () => {
  it('trims and caps a name, and reads blank or null as going back to the email', () => {
    expect(normalizeAccountDisplayName('  Work  ')).toBe('Work')
    expect(normalizeAccountDisplayName('x'.repeat(200))).toHaveLength(80)
    expect(normalizeAccountDisplayName('   ')).toBeNull()
    expect(normalizeAccountDisplayName(null)).toBeNull()
    expect(() => normalizeAccountDisplayName(7)).toThrow('An account name must be text.')
  })

  it('renames only the named account and clears a name with null', () => {
    const accounts = [
      { id: 'a', email: 'a@x' },
      { id: 'b', email: 'b@x', displayName: 'Old' }
    ]
    expect(renameManagedAccount(accounts, 'a', 'Personal')).toEqual([
      { id: 'a', email: 'a@x', displayName: 'Personal' },
      { id: 'b', email: 'b@x', displayName: 'Old' }
    ])
    expect(renameManagedAccount(accounts, 'b', null)[1]).toEqual({ id: 'b', email: 'b@x' })
    expect(() => renameManagedAccount(accounts, 'gone', 'x')).toThrow('no longer exists')
  })
})
