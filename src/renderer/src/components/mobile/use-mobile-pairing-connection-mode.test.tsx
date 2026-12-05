// @vitest-environment happy-dom

import { renderHook } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { MobilePairingConnectionMode } from '../../../../shared/mobile-pairing-connection-mode'
import type { OrcaProfileAuthStatus } from '../../../../shared/orca-profiles'
import { useMobilePairingConnectionMode } from './use-mobile-pairing-connection-mode'

type StoreState = {
  orcaProfileAuthStatus: OrcaProfileAuthStatus | null
  settings: { mobilePairingConnectionMode?: MobilePairingConnectionMode }
}

const mocks = vi.hoisted(() => ({ state: {} as StoreState }))

vi.mock('@/store', () => ({
  useAppStore: (selector: (state: StoreState) => unknown) => selector(mocks.state)
}))

function authStatus(
  state: OrcaProfileAuthStatus['state'],
  configured: boolean
): OrcaProfileAuthStatus {
  return { activeProfileId: 'profile-1', configured, state, persistence: 'none' }
}

describe('useMobilePairingConnectionMode', () => {
  beforeEach(() => {
    mocks.state = { orcaProfileAuthStatus: authStatus('local', true), settings: {} }
  })

  it('restores a saved local-only preference', () => {
    mocks.state.settings = { mobilePairingConnectionMode: 'local-only' }
    const { result } = renderHook(() => useMobilePairingConnectionMode())
    expect(result.current[0]).toBe('local-only')
  })

  it('falls back to LAN when the build has no relay', () => {
    mocks.state.orcaProfileAuthStatus = authStatus('unconfigured', false)
    const { result } = renderHook(() => useMobilePairingConnectionMode())
    expect(result.current[0]).toBe('local-only')
  })

  it('returns the saved Relay choice once the relay is available again', () => {
    mocks.state.settings = { mobilePairingConnectionMode: 'automatic' }
    mocks.state.orcaProfileAuthStatus = authStatus('unconfigured', false)
    const { result, rerender } = renderHook(() => useMobilePairingConnectionMode())
    expect(result.current[0]).toBe('local-only')

    mocks.state.orcaProfileAuthStatus = authStatus('connected', true)
    rerender()
    expect(result.current[0]).toBe('automatic')
  })

  it('keeps Relay while the auth status has not loaded yet', () => {
    mocks.state.orcaProfileAuthStatus = null
    const { result } = renderHook(() => useMobilePairingConnectionMode())
    expect(result.current[0]).toBe('automatic')
  })
})
