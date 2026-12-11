import { describe, expect, it } from 'vitest'
import { submitByteFormOf } from './terminal-submit-byte'

describe('submitByteFormOf (ORCA-1663)', () => {
  it('names each byte form an agent composer reads as Enter', () => {
    expect(submitByteFormOf('\r')).toBe('cr')
    expect(submitByteFormOf('\n')).toBe('lf')
    expect(submitByteFormOf('\x1b[13u')).toBe('csi-u-enter')
    expect(submitByteFormOf('\x1b[13;1:3u')).toBe('csi-u-enter')
    expect(submitByteFormOf('\x1bOM')).toBe('ss3-enter')
  })

  it('ignores typing, other keys and the newlines inside a bracketed paste', () => {
    expect(submitByteFormOf('debe incluir el ')).toBeNull()
    expect(submitByteFormOf('\x1b[A')).toBeNull()
    expect(submitByteFormOf('\x1b[32u')).toBeNull()
    expect(submitByteFormOf('\x1b[200~line one\nline two\r\x1b[201~')).toBeNull()
    expect(submitByteFormOf('\x1b[200~pasted\x1b[201~\r')).toBe('cr')
  })
})
