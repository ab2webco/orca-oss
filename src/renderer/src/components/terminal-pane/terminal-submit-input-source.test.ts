import { afterEach, describe, expect, it, vi } from 'vitest'
import { noteTerminalSubmitInputSource } from './terminal-submit-input-source'

describe('noteTerminalSubmitInputSource (ORCA-1663)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('names the source only for a write that carries a submit byte', () => {
    const noteInputSource = vi.fn()
    vi.stubGlobal('window', { api: { pty: { noteInputSource } } })

    noteTerminalSubmitInputSource('pty-1', 'ime-native-text', 'é')
    noteTerminalSubmitInputSource(null, 'shortcut', '\r')
    noteTerminalSubmitInputSource('pty-1', 'shortcut', '\x1b[13;2u')
    noteTerminalSubmitInputSource('pty-2', 'ime-composition', '\n')

    expect(noteInputSource.mock.calls).toEqual([
      ['pty-1', 'shortcut'],
      ['pty-2', 'ime-composition']
    ])
  })
})
