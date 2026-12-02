import { createRequire } from 'node:module'
import { afterEach, describe, expect, it, vi } from 'vitest'

// Why: load the @react-navigation/core copy expo-router ships, so the test runs the
// patched query-string and the decode-uri-component the app actually bundles (ORCA-1523).
const requireFromApp = createRequire(import.meta.url)
const requireFromRouter = createRequire(requireFromApp.resolve('expo-router/package.json'))
const requireFromNavigation = createRequire(
  requireFromRouter.resolve('@react-navigation/native/package.json')
)
const { getStateFromPath } = (await import(
  requireFromNavigation.resolve('@react-navigation/core')
)) as typeof import('@react-navigation/core')

const linking = { screens: { session: 'h/:hostId/session/:worktreeId' } }

function sessionParams(path: string): Record<string, unknown> | undefined {
  return getStateFromPath(path, linking)?.routes[0]?.params as Record<string, unknown> | undefined
}

describe('deep-link query decoding', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('decodes a percent-encoded deep link through the linking config', () => {
    const params = sessionParams('h/host-1/session/wt-1?file=src%2Fcaf%C3%A9.ts&bad=%E0%A4%A')

    expect(params).toEqual({
      hostId: 'host-1',
      worktreeId: 'wt-1',
      file: 'src/café.ts',
      // Malformed UTF-8 falls back to the custom decoder, which keeps it literal.
      bad: '%E0%A4%A'
    })
  })

  it('decodes a long run of malformed percent bytes in linear work (GHSA-qr28-fpjm-wq7f)', () => {
    const decodeSpy = vi.spyOn(globalThis, 'decodeURIComponent')

    const params = sessionParams(`h/host-1/session/wt-1?q=${'%C2'.repeat(200)}`)

    expect(params?.q).toBe('�'.repeat(200))
    // decode-uri-component 0.2.2 makes about 80,000 calls for this input; 0.5.1 makes a handful.
    expect(decodeSpy.mock.calls.length).toBeLessThan(50)
  })
})
