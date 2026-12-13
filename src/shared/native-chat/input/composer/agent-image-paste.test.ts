import { describe, expect, it } from 'vitest'
import { formatNativeChatFileReference } from './agent-image-paste'

describe('formatNativeChatFileReference', () => {
  it('quotes a path with spaces in whichever quote it does not contain', () => {
    expect(formatNativeChatFileReference('/tmp/a.png')).toBe('@/tmp/a.png')
    expect(formatNativeChatFileReference('/tmp/my pic.png')).toBe('@"/tmp/my pic.png"')
    expect(formatNativeChatFileReference('/tmp/say "hi".png')).toBe(`@'/tmp/say "hi".png'`)
  })

  it('escapes backslashes as well as quotes when a path holds both quote kinds', () => {
    expect(formatNativeChatFileReference(`C:\\it's "x"\\`)).toBe(`@"C:\\\\it's \\"x\\"\\\\"`)
  })
})
