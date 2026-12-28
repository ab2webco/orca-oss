import { describe, expect, it } from 'vitest'
import { withoutExitedPanePty, withPaneBoundPty } from './use-pane-bound-pty-ids'

describe('pane bound PTY ids', () => {
  it('binds, keeps the same object for the same id, and unbinds on null', () => {
    const bound = withPaneBoundPty({}, 1, 'pty-a')
    expect(bound).toEqual({ 1: 'pty-a' })
    // Why: an unchanged bind must not hand React a new object, or every reattach re-renders.
    expect(withPaneBoundPty(bound, 1, 'pty-a')).toBe(bound)
    expect(withPaneBoundPty(bound, 1, 'pty-b')).toEqual({ 1: 'pty-b' })
    expect(withPaneBoundPty(bound, 1, null)).toEqual({})
    expect(withPaneBoundPty(bound, 2, null)).toBe(bound)
  })

  it('drops a pane only when the PTY that exited is the one it holds', () => {
    const bound = { 1: 'pty-new', 2: 'pty-b' }
    expect(withoutExitedPanePty(bound, 1, 'pty-old')).toBe(bound)
    expect(withoutExitedPanePty(bound, 1, 'pty-new')).toEqual({ 2: 'pty-b' })
  })
})
