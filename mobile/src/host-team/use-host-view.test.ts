import { describe, expect, it } from 'vitest'
import { hostViewOf } from './use-host-view'

describe('hostViewOf', () => {
  it('accepts only the two host views, so a stale or hand-typed value falls back to Team', () => {
    expect(hostViewOf('team')).toBe('team')
    expect(hostViewOf('workspaces')).toBe('workspaces')
    expect(hostViewOf('inbox')).toBeNull()
    expect(hostViewOf(null)).toBeNull()
    expect(hostViewOf(undefined)).toBeNull()
  })
})
