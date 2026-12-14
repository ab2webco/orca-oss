import { sha256 } from '@noble/hashes/sha256'
import type { HostProfile } from '../transport/types'

export type PairedHost = { id: string; name: string }

/** The desktop's fingerprintOrchestrationPeer: SHA-256 of the host key's bytes, base64url, no padding. */
export function hostPeerFingerprintOf(publicKeyB64: string): string {
  const bytes = Uint8Array.from(atob(publicKeyB64), (char) => char.charCodeAt(0))
  let binary = ''
  for (const byte of sha256(bytes)) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** Every host this phone is paired with, by the key fingerprint a lead's game.state names it with. */
export function pairedHostsByFingerprint(hosts: readonly HostProfile[]): Map<string, PairedHost> {
  return new Map(
    hosts.flatMap((host) => {
      try {
        return [
          [hostPeerFingerprintOf(host.publicKeyB64), { id: host.id, name: host.name }] as const
        ]
      } catch {
        return []
      }
    })
  )
}
