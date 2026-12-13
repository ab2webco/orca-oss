import { createHash, randomBytes } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { hostPeerFingerprintOf, pairedHostsByFingerprint } from './host-peer-fingerprint'
import type { HostProfile } from '../transport/types'

// Mirrors fingerprintOrchestrationPeer in src/main/runtime/orchestration/environment-transport.ts.
const desktopFingerprintOf = (publicKeyB64: string): string =>
  createHash('sha256').update(Buffer.from(publicKeyB64, 'base64')).digest('base64url')

const host = (id: string, publicKeyB64: string) => ({ id, name: id, publicKeyB64 }) as HostProfile

describe('hostPeerFingerprintOf', () => {
  it("names a host exactly as the desktop's game.state does", () => {
    for (let i = 0; i < 20; i++) {
      const key = randomBytes(32).toString('base64')
      expect(hostPeerFingerprintOf(key)).toBe(desktopFingerprintOf(key))
    }
  })
})

describe('pairedHostsByFingerprint', () => {
  it('finds each paired host by its fingerprint and skips a profile whose key cannot be read', () => {
    const key = randomBytes(32).toString('base64')
    const hosts = pairedHostsByFingerprint([host('imac', key), host('broken', '%%%')])

    expect(hosts.get(desktopFingerprintOf(key))).toEqual({ id: 'imac', name: 'imac' })
    expect(hosts.size).toBe(1)
  })
})
