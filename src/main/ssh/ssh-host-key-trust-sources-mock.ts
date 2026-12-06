import { vi } from 'vitest'
import type * as trustSources from './ssh-host-key-trust-sources'
import type { HostKeyTrustSources } from './ssh-host-key-trust-sources'
import { parseKnownHosts } from './ssh-known-hosts'
import { knownHostsLine } from './ssh-host-key-test-keys'

type TrustSourcesModule = typeof trustSources

// Why: the harness's default server key is known for every host, so only host key tests meet first contact.
const defaultTrustSources = (): HostKeyTrustSources => ({
  knownHosts: parseKnownHosts(knownHostsLine('*', 'ssh-ed25519', 1)),
  trustSourceUnreadable: false,
  orcaStore: []
})

/** Keeps SSH connection tests off the developer's real known_hosts and Orca data folder. */
export const loadHostKeyTrustSourcesMock = vi.fn<TrustSourcesModule['loadHostKeyTrustSources']>()
export const rememberHostKeyMock = vi.fn<TrustSourcesModule['rememberHostKey']>()

export function resetHostKeyTrustSourcesMocks(): void {
  loadHostKeyTrustSourcesMock.mockReset()
  loadHostKeyTrustSourcesMock.mockImplementation(async () => defaultTrustSources())
  rememberHostKeyMock.mockReset()
  rememberHostKeyMock.mockResolvedValue(undefined)
}
resetHostKeyTrustSourcesMocks()

export function createHostKeyTrustSourcesModule(): TrustSourcesModule {
  return {
    loadHostKeyTrustSources: loadHostKeyTrustSourcesMock,
    rememberHostKey: rememberHostKeyMock
  }
}
