import { describe, expect, it, vi } from 'vitest'
import type { GameAgent } from '../../shared/orchestrator-game-state'
import { withRemotePeerFingerprints } from './orchestrator-game-remote-peer'

const agent = (paneKey: string, environmentId?: string): GameAgent =>
  ({
    paneKey,
    state: 'working',
    isMember: true,
    ...(environmentId ? { remote: { host: 'imac', environmentId, stateKnown: true } } : {})
  }) as GameAgent

describe('withRemotePeerFingerprints', () => {
  it("names each paired-host member's host by its key fingerprint, reading each host once", () => {
    const fingerprintOf = vi.fn((id: string) => `fp-${id}`)
    const state = withRemotePeerFingerprints(
      { agents: [agent('local'), agent('a', 'env-1'), agent('b', 'env-1'), agent('c', 'env-2')] },
      fingerprintOf
    )

    expect(state.agents.map((one) => one.remote?.peerFingerprint ?? null)).toEqual([
      null,
      'fp-env-1',
      'fp-env-1',
      'fp-env-2'
    ])
    expect(fingerprintOf).toHaveBeenCalledTimes(2)
  })

  it('leaves the state as it was when no host can be resolved', () => {
    const before = { agents: [agent('a', 'gone')] }

    expect(withRemotePeerFingerprints(before, () => null)).toBe(before)
  })
})
